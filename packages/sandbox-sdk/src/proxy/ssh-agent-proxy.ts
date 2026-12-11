import { createPrivateKey, createPublicKey, randomBytes, sign, type KeyObject } from "node:crypto";
import { chmodSync, rmSync } from "node:fs";
import net, { type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const SSH_AGENT_FAILURE = 5;
const SSH_AGENTC_REQUEST_IDENTITIES = 11;
const SSH_AGENT_IDENTITIES_ANSWER = 12;
const SSH_AGENTC_SIGN_REQUEST = 13;
const SSH_AGENT_SIGN_RESPONSE = 14;

const SSH_AGENT_RSA_SHA2_256 = 0x02;
const SSH_AGENT_RSA_SHA2_512 = 0x04;
const MAX_MESSAGE_BYTES = 256 * 1024;

export interface SshAgentKeySpec {
  id?: string;
  privateKeyPem: string;
  comment?: string;
}

export interface RegisteredSshKey {
  id: string;
  comment: string;
  keyType: string;
  publicKeyBlob: Buffer;
}

export interface SshAgentSignEvent {
  keyId: string;
  comment: string;
  keyType: string;
  dataLength: number;
}

export interface SshAgentProxyOptions {
  socketPath?: string;
  onSign?: (event: SshAgentSignEvent) => boolean | Promise<boolean>;
}

export interface SshAgentProxy {
  readonly socketPath: string;
  registerKey(spec: SshAgentKeySpec): RegisteredSshKey;
  revokeKey(id: string): void;
  listKeys(): RegisteredSshKey[];
  close(): Promise<void>;
}

interface StoredKey extends RegisteredSshKey {
  privateKey: KeyObject;
}

function sshString(buf: Buffer | string): Buffer {
  const data = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  return Buffer.concat([len, data]);
}

function sshMpint(buf: Buffer): Buffer {
  let i = 0;
  while (i < buf.length && buf[i] === 0) i++;
  const trimmed = buf.subarray(i);
  if (trimmed.length === 0) return sshString(Buffer.alloc(0));
  if ((trimmed[0]! & 0x80) !== 0) {
    return sshString(Buffer.concat([Buffer.from([0x00]), trimmed]));
  }
  return sshString(trimmed);
}

function frameMessage(type: number, payload: Buffer): Buffer {
  const len = Buffer.alloc(5);
  len.writeUInt32BE(1 + payload.length, 0);
  len[4] = type;
  return Buffer.concat([len, payload]);
}

function readSshString(buf: Buffer, offset: number): { value: Buffer; next: number } | null {
  if (offset + 4 > buf.length) return null;
  const len = buf.readUInt32BE(offset);
  if (offset + 4 + len > buf.length) return null;
  return { value: buf.subarray(offset + 4, offset + 4 + len), next: offset + 4 + len };
}

function publicKeyBlobOf(privateKey: KeyObject): { keyType: string; blob: Buffer } {
  const pub = createPublicKey(privateKey);
  if (pub.asymmetricKeyType === "ed25519") {
    const jwk = pub.export({ format: "jwk" }) as { x?: string };
    if (!jwk.x) throw new Error("Invalid Ed25519 key.");
    const raw = Buffer.from(jwk.x, "base64url");
    return {
      keyType: "ssh-ed25519",
      blob: Buffer.concat([sshString("ssh-ed25519"), sshString(raw)]),
    };
  }
  if (pub.asymmetricKeyType === "rsa") {
    const jwk = pub.export({ format: "jwk" }) as { e?: string; n?: string };
    if (!jwk.e || !jwk.n) throw new Error("Invalid RSA key.");
    return {
      keyType: "ssh-rsa",
      blob: Buffer.concat([
        sshString("ssh-rsa"),
        sshMpint(Buffer.from(jwk.e, "base64url")),
        sshMpint(Buffer.from(jwk.n, "base64url")),
      ]),
    };
  }
  throw new Error(`Unsupported SSH key type: ${pub.asymmetricKeyType ?? "unknown"}`);
}

function signBlob(key: StoredKey, data: Buffer, flags: number): Buffer {
  if (key.keyType === "ssh-ed25519") {
    const sig = sign(null, data, key.privateKey);
    return Buffer.concat([sshString("ssh-ed25519"), sshString(sig)]);
  }
  if (key.keyType === "ssh-rsa") {
    if ((flags & SSH_AGENT_RSA_SHA2_512) !== 0) {
      const sig = sign("sha512", data, key.privateKey);
      return Buffer.concat([sshString("rsa-sha2-512"), sshString(sig)]);
    }
    if ((flags & SSH_AGENT_RSA_SHA2_256) !== 0) {
      const sig = sign("sha256", data, key.privateKey);
      return Buffer.concat([sshString("rsa-sha2-256"), sshString(sig)]);
    }
    const sig = sign("sha1", data, key.privateKey);
    return Buffer.concat([sshString("ssh-rsa"), sshString(sig)]);
  }
  throw new Error(`Unsupported key type: ${key.keyType}`);
}

export async function startSshAgentProxy(
  options: SshAgentProxyOptions = {},
): Promise<SshAgentProxy> {
  const socketPath =
    options.socketPath ??
    path.join(tmpdir(), `ta-ssh-agent-${process.pid}-${randomBytes(6).toString("hex")}.sock`);
  const keys = new Map<string, StoredKey>();

  const handleMessage = async (type: number, payload: Buffer): Promise<Buffer> => {
    if (type === SSH_AGENTC_REQUEST_IDENTITIES) {
      const count = Buffer.alloc(4);
      count.writeUInt32BE(keys.size, 0);
      const parts: Buffer[] = [count];
      for (const entry of keys.values()) {
        parts.push(sshString(entry.publicKeyBlob), sshString(entry.comment));
      }
      return frameMessage(SSH_AGENT_IDENTITIES_ANSWER, Buffer.concat(parts));
    }

    if (type === SSH_AGENTC_SIGN_REQUEST) {
      const keyField = readSshString(payload, 0);
      if (!keyField) return frameMessage(SSH_AGENT_FAILURE, Buffer.alloc(0));
      const dataField = readSshString(payload, keyField.next);
      if (!dataField || dataField.next + 4 > payload.length) {
        return frameMessage(SSH_AGENT_FAILURE, Buffer.alloc(0));
      }
      const flags = payload.readUInt32BE(dataField.next);
      const matched = [...keys.values()].find((k) => k.publicKeyBlob.equals(keyField.value));
      if (!matched) return frameMessage(SSH_AGENT_FAILURE, Buffer.alloc(0));
      if (options.onSign) {
        const allowed = await options.onSign({
          keyId: matched.id,
          comment: matched.comment,
          keyType: matched.keyType,
          dataLength: dataField.value.length,
        });
        if (!allowed) return frameMessage(SSH_AGENT_FAILURE, Buffer.alloc(0));
      }
      try {
        const sig = signBlob(matched, dataField.value, flags);
        return frameMessage(SSH_AGENT_SIGN_RESPONSE, sshString(sig));
      } catch {
        return frameMessage(SSH_AGENT_FAILURE, Buffer.alloc(0));
      }
    }

    return frameMessage(SSH_AGENT_FAILURE, Buffer.alloc(0));
  };

  const server = net.createServer((socket: Socket) => {
    let buffer = Buffer.alloc(0);
    let queue = Promise.resolve();

    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const msgLen = buffer.readUInt32BE(0);
        if (msgLen === 0 || msgLen > MAX_MESSAGE_BYTES) {
          socket.destroy();
          return;
        }
        if (buffer.length < 4 + msgLen) break;
        const type = buffer[4]!;
        const payload = buffer.subarray(5, 4 + msgLen);
        buffer = buffer.subarray(4 + msgLen);
        queue = queue.then(async () => {
          const reply = await handleMessage(type, payload);
          if (!socket.destroyed) socket.write(reply);
        });
      }
    });
    socket.on("error", () => {});
  });

  rmSync(socketPath, { force: true });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => {
      server.off("error", reject);
      resolve();
    });
  });
  chmodSync(socketPath, 0o600);

  return {
    socketPath,
    registerKey(spec) {
      const id = spec.id ?? `ssh_${randomBytes(6).toString("hex")}`;
      const privateKey = createPrivateKey(spec.privateKeyPem);
      const { keyType, blob } = publicKeyBlobOf(privateKey);
      const entry: StoredKey = {
        id,
        comment: spec.comment ?? id,
        keyType,
        publicKeyBlob: blob,
        privateKey,
      };
      keys.set(id, entry);
      return {
        id: entry.id,
        comment: entry.comment,
        keyType: entry.keyType,
        publicKeyBlob: Buffer.from(entry.publicKeyBlob),
      };
    },
    revokeKey(id) {
      keys.delete(id);
    },
    listKeys() {
      return [...keys.values()].map((entry) => ({
        id: entry.id,
        comment: entry.comment,
        keyType: entry.keyType,
        publicKeyBlob: Buffer.from(entry.publicKeyBlob),
      }));
    },
    close() {
      return new Promise<void>((resolve) => {
        keys.clear();
        server.close(() => {
          rmSync(socketPath, { force: true });
          resolve();
        });
      });
    },
  };
}
