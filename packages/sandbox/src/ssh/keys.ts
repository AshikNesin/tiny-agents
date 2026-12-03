import { createRequire } from "node:module";
import type Ssh2 from "ssh2";

const requireFromHere = createRequire(import.meta.url);

export function loadSsh2(): typeof Ssh2 {
  return requireFromHere("ssh2") as typeof Ssh2;
}

const KEY_COMMENT = "tiny-agents";

export function generateSshKey(): string {
  return loadSsh2().utils.generateKeyPairSync("ed25519", { comment: KEY_COMMENT }).private;
}

export function sshPublicKey(privateKey: string): string | undefined {
  const parsed = loadSsh2().utils.parseKey(privateKey);
  const key = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!key || key instanceof Error || !key.isPrivateKey()) return undefined;
  return `${key.type} ${key.getPublicSSH().toString("base64")} ${KEY_COMMENT}`;
}
