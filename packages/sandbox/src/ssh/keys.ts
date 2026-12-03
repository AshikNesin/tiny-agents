import ssh2 from "ssh2";

const KEY_COMMENT = "tiny-agents";

export function generateSshKey(): string {
  return ssh2.utils.generateKeyPairSync("ed25519", { comment: KEY_COMMENT }).private;
}

export function sshPublicKey(privateKey: string): string | undefined {
  const parsed = ssh2.utils.parseKey(privateKey);
  const key = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!key || key instanceof Error || !key.isPrivateKey()) return undefined;
  return `${key.type} ${key.getPublicSSH().toString("base64")} ${KEY_COMMENT}`;
}
