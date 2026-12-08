import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  DEFAULT_SSH_USER,
  generateSshKey,
  sshMachine,
  sshPublicKey,
  type HostKeyStore,
  type SshEndpoint,
} from "@tiny-agents/sandbox";
import type { EditorSshTarget } from "../../../shared/api/code";
import { appEnv, type AppEnv } from "../../env";
import { app } from "../../app-root";
import { hasStoredOption, readSetting, saveSetting } from "../options/options";
import { oneWord } from "../options/option-checks";
import { secretKeyProblem } from "../../crypto/secret-box";
import type { AppSandboxPlace } from "../sandbox/sandbox-place";

const OPTIONS = {
  sandboxHost: {
    env: "SANDBOX_HOST",
    problem: oneWord("a host name"),
    label: "Sandbox host",
    hint: "The VM's host name or IP, reached over SSH.",
    placeholder: "tiny-agents-vm",
  },
  sandboxUser: {
    env: "SANDBOX_USER",
    problem: oneWord("a user name"),
    label: "Sandbox user",
    hint: "The SSH user on the VM. Empty uses the default.",
    placeholder: "exedev",
  },
  sandboxPort: {
    env: "SANDBOX_PORT",
    problem: (value: string) =>
      /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65_535
        ? undefined
        : `"${value}" is not a port, e.g. 22.`,
    label: "Sandbox SSH port",
    hint: "Empty uses 22.",
    placeholder: "22",
  },
  sandboxSshKey: {
    env: "SANDBOX_SSH_KEY",
    secret: true,
    problem: (value: string) =>
      sshPublicKey(value) ? undefined : "This is not an SSH private key without a passphrase.",
    label: "Sandbox SSH private key",
    hint: "Empty uses the key this app made.",
  },
} as const satisfies AppSandboxPlace["options"];

type VmSetting = keyof typeof OPTIONS;

const read = (key: VmSetting, env: AppEnv) => readSetting(key, OPTIONS[key], env);

export function vmHost(env: AppEnv = appEnv()): string | undefined {
  return read("sandboxHost", env);
}

export function vmPrivateKey(env: AppEnv = appEnv()): string | undefined {
  const inline = env.SANDBOX_SSH_KEY;
  if (inline) return `${inline.replaceAll("\\n", "\n").trim()}\n`;
  const path = env.SANDBOX_SSH_KEY_FILE;
  if (!path) return appSandboxKey(env);
  const keyFiles = app().sandboxKeyFiles;
  if (keyFiles.has(path)) return keyFiles.get(path) || undefined;
  let key = "";
  try {
    key = readFileSync(path, "utf8");
  } catch (error) {
    console.error(
      `SANDBOX_SSH_KEY_FILE ${path} can't be read (${(error as Error).message}). ` +
        "Run `pnpm sandbox:up` to create the local sandbox's key, or unset it for Tailscale SSH.",
    );
  }
  keyFiles.set(path, key);
  return key || undefined;
}

function appSandboxKey(env: AppEnv): string | undefined {
  const saved = read("sandboxSshKey", env);
  if (saved) return `${saved}\n`;
  if (hasStoredOption("sandboxSshKey")) return undefined;
  const sealing = appEnv().SECRETS_KEY;
  if (!sealing || secretKeyProblem(sealing)) return undefined;
  const made = generateSshKey();
  saveSetting("sandboxSshKey", OPTIONS.sandboxSshKey, made, env);
  return made;
}

export function vmPublicKey(env: AppEnv = appEnv()): string | null {
  const key = vmPrivateKey(env);
  return (key && sshPublicKey(key)) ?? null;
}

export function writeVmPublicKey(env: AppEnv = appEnv()): void {
  const file = env.SANDBOX_PUBLIC_KEY_FILE;
  const key = file ? vmPublicKey(env) : null;
  if (!file || !key) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${key}\n`);
  } catch (error) {
    console.error(
      `SANDBOX_PUBLIC_KEY_FILE ${file} can't be written (${(error as Error).message}). ` +
        "The sandbox container waits for this key, so it will not accept the app's SSH key.",
    );
  }
}

export function vmEndpoint(env: AppEnv, hostKeys: HostKeyStore): SshEndpoint | undefined {
  const host = vmHost(env);
  if (!host) return undefined;
  const port = read("sandboxPort", env);
  return {
    host,
    port: port ? Number(port) : undefined,
    user: read("sandboxUser", env),
    hostKeys,
    privateKey: vmPrivateKey(env),
  };
}

function remoteHost(host: string): string | null {
  return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1|\[::1\])$/i.test(host) ? null : host;
}

function vmEditor(env: AppEnv): EditorSshTarget | null {
  const host = vmHost(env);
  if (!host) return null;
  const port = Number(read("sandboxPort", env));
  const keyFile = env.SANDBOX_SSH_KEY_FILE;
  return {
    host: remoteHost(host),
    user: read("sandboxUser", env) ?? DEFAULT_SSH_USER,
    port: Number.isInteger(port) && port > 0 && port !== 22 ? port : null,
    keyFile: keyFile ? resolve(keyFile) : null,
  };
}

export const vmPlace: AppSandboxPlace<VmSetting> = {
  id: "ssh",
  label: "Your VM",
  inSettings: true,
  options: OPTIONS,
  target({ env, hostKeys }) {
    const endpoint = vmEndpoint(env, hostKeys);
    if (!endpoint) return undefined;
    const { host, port, user, privateKey } = endpoint;
    return { key: JSON.stringify([host, port, user, privateKey]), machine: sshMachine(endpoint) };
  },
  setupHint: ({ env }) =>
    vmHost(env) ? undefined : "Set the sandbox host in Settings → Features.",
  publicKey: vmPublicKey,
  editor: vmEditor,
  prepare: writeVmPublicKey,
};
