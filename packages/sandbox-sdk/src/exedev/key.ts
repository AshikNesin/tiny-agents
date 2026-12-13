import { createPrivateKey, createPublicKey, hkdfSync } from "node:crypto";
import type { SshKeyPair } from "../ssh/keys";

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const KEY_TYPE = "ssh-ed25519";

const uint32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value);
  return buffer;
};

const sshString = (value: Buffer | string) => {
  const buffer = typeof value === "string" ? Buffer.from(value) : value;
  return Buffer.concat([uint32(buffer.length), buffer]);
};

export function exedevSshKey(token: string, vm: string): SshKeyPair {
  const seed = Buffer.from(
    hkdfSync("sha256", token, "", `tiny-agents exe.dev ssh key v1 ${vm}`, 32),
  );
  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]),
    format: "der",
    type: "pkcs8",
  });
  const x = createPublicKey(key).export({ format: "jwk" }).x;
  if (!x) throw new Error("Node did not give the ed25519 public key.");
  const pub = Buffer.from(x, "base64url");
  const comment = `tiny-agents-${vm}`;
  const blob = Buffer.concat([sshString(KEY_TYPE), sshString(pub)]);
  const secret = Buffer.concat([
    uint32(0),
    uint32(0),
    sshString(KEY_TYPE),
    sshString(pub),
    sshString(Buffer.concat([seed, pub])),
    sshString(comment),
  ]);
  const padding = Buffer.from(
    Array.from({ length: (8 - (secret.length % 8)) % 8 }, (_, i) => i + 1),
  );
  const body = Buffer.concat([
    Buffer.from("openssh-key-v1\0"),
    sshString("none"),
    sshString("none"),
    sshString(""),
    uint32(1),
    sshString(blob),
    sshString(Buffer.concat([secret, padding])),
  ]);
  const lines = body
    .toString("base64")
    .match(/.{1,70}/g)!
    .join("\n");
  return {
    privateKey: `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines}\n-----END OPENSSH PRIVATE KEY-----\n`,
    publicKey: `${KEY_TYPE} ${blob.toString("base64")} ${comment}`,
  };
}
