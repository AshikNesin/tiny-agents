import {
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import { isIP } from "node:net";

export interface LeafCertificate {
  certPem: string;
  keyPem: string;
}

export interface LocalCa {
  readonly caCertPem: string;
  readonly caKeyPem: string;
  certForHost(host: string): LeafCertificate;
}

function derLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let n = length;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSequence(items: readonly Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(items: readonly Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derInteger(value: Buffer | number): Buffer {
  let buf = typeof value === "number" ? Buffer.from([value]) : Buffer.from(value);
  while (buf.length > 1 && buf[0] === 0 && (buf[1]! & 0x80) === 0) {
    buf = buf.subarray(1);
  }
  if ((buf[0]! & 0x80) !== 0) {
    buf = Buffer.concat([Buffer.from([0x00]), buf]);
  }
  return derTag(0x02, buf);
}

function derBitString(content: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), content]));
}

function derOctetString(content: Buffer): Buffer {
  return derTag(0x04, content);
}

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map(Number);
  const out: number[] = [parts[0]! * 40 + parts[1]!];
  for (let i = 2; i < parts.length; i++) {
    let val = parts[i]!;
    const encoded: number[] = [val & 0x7f];
    val >>>= 7;
    while (val > 0) {
      encoded.unshift((val & 0x7f) | 0x80);
      val >>>= 7;
    }
    out.push(...encoded);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8String(text: string): Buffer {
  return derTag(0x0c, Buffer.from(text, "utf8"));
}

function derTime(date: Date): Buffer {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const year = date.getUTCFullYear();
  const rest =
    `${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  if (year >= 1950 && year < 2050) {
    return derTag(0x17, Buffer.from(`${pad(year % 100)}${rest}`, "ascii"));
  }
  return derTag(0x18, Buffer.from(`${pad(year, 4)}${rest}`, "ascii"));
}

function derExplicit(tagNum: number, content: Buffer): Buffer {
  return derTag(0xa0 | tagNum, content);
}

function derName(commonName: string): Buffer {
  return derSequence([derSet([derSequence([derOid("2.5.4.3"), derUtf8String(commonName)])])]);
}

function derExtension(oid: string, critical: boolean, value: Buffer): Buffer {
  const parts: Buffer[] = [derOid(oid)];
  if (critical) parts.push(derTag(0x01, Buffer.from([0xff])));
  parts.push(derOctetString(value));
  return derSequence(parts);
}

function ipBytes(ip: string): Buffer | undefined {
  const v = isIP(ip);
  if (v === 4) {
    return Buffer.from(ip.split(".").map(Number));
  }
  if (v === 6) {
    const [left, right] = ip.split("::");
    const leftParts = left ? left.split(":").filter(Boolean) : [];
    const rightParts = right ? right.split(":").filter(Boolean) : [];
    const missing = 8 - leftParts.length - rightParts.length;
    const full = [...leftParts, ...Array<string>(Math.max(0, missing)).fill("0"), ...rightParts];
    const out = Buffer.alloc(16);
    for (let i = 0; i < 8; i++) {
      out.writeUInt16BE(parseInt(full[i] ?? "0", 16), i * 2);
    }
    return out;
  }
  return undefined;
}

function sanExtension(host: string): Buffer {
  const bare = host.replace(/^\[|\]$/g, "");
  const ip = ipBytes(bare);
  const entry = ip ? derTag(0x87, ip) : derTag(0x82, Buffer.from(bare, "ascii"));
  return derExtension("2.5.29.17", false, derSequence([entry]));
}

function toPem(label: string, der: Buffer): string {
  const b64 = der.toString("base64");
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

const ECDSA_WITH_SHA256 = derSequence([derOid("1.2.840.10045.4.3.2")]);

function signCertificate(params: {
  subjectCn: string;
  issuerCn: string;
  subjectPublicKey: KeyObject;
  issuerPrivateKey: KeyObject;
  isCa: boolean;
  sanHost?: string;
  validDays: number;
}): string {
  const serial = randomBytes(16);
  serial[0] = serial[0]! & 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const now = new Date();
  const notBefore = new Date(now.getTime() - 60_000);
  const notAfter = new Date(now.getTime() + params.validDays * 86_400_000);

  const spki = params.subjectPublicKey.export({ type: "spki", format: "der" }) as Buffer;

  const extensions: Buffer[] = [
    derExtension(
      "2.5.29.19",
      true,
      params.isCa ? derSequence([derTag(0x01, Buffer.from([0xff]))]) : derSequence([]),
    ),
    derExtension("2.5.29.15", true, derBitString(Buffer.from([params.isCa ? 0x06 : 0x80]))),
  ];

  if (!params.isCa) {
    extensions.push(derExtension("2.5.29.37", false, derSequence([derOid("1.3.6.1.5.5.7.3.1")])));
    if (params.sanHost) extensions.push(sanExtension(params.sanHost));
  }

  const tbs = derSequence([
    derExplicit(0, derInteger(2)),
    derInteger(serial),
    ECDSA_WITH_SHA256,
    derName(params.issuerCn),
    derSequence([derTime(notBefore), derTime(notAfter)]),
    derName(params.subjectCn),
    spki,
    derExplicit(3, derSequence(extensions)),
  ]);

  const signature = sign("sha256", tbs, params.issuerPrivateKey);
  const certDer = derSequence([tbs, ECDSA_WITH_SHA256, derBitString(signature)]);
  return toPem("CERTIFICATE", certDer);
}

export function generateLocalCa(commonName = "tiny-agents Egress Proxy CA"): LocalCa {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const caKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const caCertPem = signCertificate({
    subjectCn: commonName,
    issuerCn: commonName,
    subjectPublicKey: publicKey,
    issuerPrivateKey: privateKey,
    isCa: true,
    validDays: 365,
  });
  const cache = new Map<string, LeafCertificate>();
  const issuerPrivateKey = createPrivateKey(caKeyPem);

  return {
    caCertPem,
    caKeyPem,
    certForHost(host: string): LeafCertificate {
      const normalized = host.toLowerCase();
      const cached = cache.get(normalized);
      if (cached) return cached;
      const leaf = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
      const keyPem = leaf.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
      const certPem = signCertificate({
        subjectCn: normalized,
        issuerCn: commonName,
        subjectPublicKey: leaf.publicKey,
        issuerPrivateKey,
        isCa: false,
        sanHost: normalized,
        validDays: 90,
      });
      const entry = { certPem, keyPem };
      if (cache.size > 256) {
        const first = cache.keys().next().value;
        if (first) cache.delete(first);
      }
      cache.set(normalized, entry);
      return entry;
    },
  };
}
