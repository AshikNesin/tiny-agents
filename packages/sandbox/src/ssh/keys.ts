import { createRequire } from "node:module";
import type Ssh2 from "ssh2";

const requireFromHere = createRequire(import.meta.url);

export function loadSsh2(): typeof Ssh2 {
  return requireFromHere("ssh2") as typeof Ssh2;
}

const KEY_COMMENT = "tiny-agents";

const KEY_ATTEMPTS = 8;

export interface SshKeyPair {
  privateKey: string;
  publicKey: string;
}

export function generateSshKeyPair(comment = KEY_COMMENT): SshKeyPair {
  for (let attempt = 0; attempt < KEY_ATTEMPTS; attempt++) {
    const pair = loadSsh2().utils.generateKeyPairSync("ed25519", { comment });
    if (sshPublicKey(pair.private)) return { privateKey: pair.private, publicKey: pair.public };
  }
  throw new Error(`ssh2 made ${KEY_ATTEMPTS} ed25519 keys in a row that it cannot read back.`);
}

export function generateSshKey(): string {
  return generateSshKeyPair().privateKey;
}

export function sshPublicKey(privateKey: string): string | undefined {
  const parsed = loadSsh2().utils.parseKey(privateKey);
  const key = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!key || key instanceof Error || !key.isPrivateKey()) return undefined;
  return `${key.type} ${key.getPublicSSH().toString("base64")} ${KEY_COMMENT}`;
}
