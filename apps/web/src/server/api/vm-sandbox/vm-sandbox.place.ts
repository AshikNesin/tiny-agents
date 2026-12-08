import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  DEFAULT_SSH_USER,
  generateSshKey,
  sshMachine,
  sshPublicKey,
  type HostKeyStore,
  type PlaceSettings,
  type SshEndpoint,
} from "@tiny-agents/sandbox";
import type { EditorSshTarget } from "../../../shared/api/code";
import { appEnv, type AppEnv } from "../../env";
import { app } from "../../app-root";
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

export type VmSettings = PlaceSettings<VmSetting, AppEnv>;

export function vmHost({ setting }: VmSettings): string | undefined {
  return setting("sandboxHost");
}

export function vmPrivateKey(input: VmSettings): string | undefined {
  const { env } = input;
  const inline = env.SANDBOX_SSH_KEY;
  if (inline) return `${inline.replaceAll("\\n", "\n").trim()}\n`;
  const path = env.SANDBOX_SSH_KEY_FILE;
  if (!path) return appSandboxKey(input);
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

function appSandboxKey({ setting, stored, save }: VmSettings): string | undefined {
  const saved = setting("sandboxSshKey");
  if (saved) return `${saved}\n`;
  if (stored("sandboxSshKey")) return undefined;
  const sealing = appEnv().SECRETS_KEY;
  if (!sealing || secretKeyProblem(sealing)) return undefined;
  const made = generateSshKey();
  save("sandboxSshKey", made);
  return made;
}

export function vmPublicKey(input: VmSettings): string | null {
  const key = vmPrivateKey(input);
  return (key && sshPublicKey(key)) ?? null;
}

export function writeVmPublicKey(input: VmSettings): void {
  const file = input.env.SANDBOX_PUBLIC_KEY_FILE;
  const key = file ? vmPublicKey(input) : null;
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

export function vmEndpoint(input: VmSettings, hostKeys: HostKeyStore): SshEndpoint | undefined {
  const host = vmHost(input);
  if (!host) return undefined;
  const port = input.setting("sandboxPort");
  return {
    host,
    port: port ? Number(port) : undefined,
    user: input.setting("sandboxUser"),
    hostKeys,
    privateKey: vmPrivateKey(input),
  };
}

function remoteHost(host: string): string | null {
  return /^(localhost|127\.0\.0\.1|0\.0\.0\.0|::1|\[::1\])$/i.test(host) ? null : host;
}

function vmEditor(input: VmSettings): EditorSshTarget | null {
  const host = vmHost(input);
  if (!host) return null;
  const port = Number(input.setting("sandboxPort"));
  const keyFile = input.env.SANDBOX_SSH_KEY_FILE;
  return {
    host: remoteHost(host),
    user: input.setting("sandboxUser") ?? DEFAULT_SSH_USER,
    port: Number.isInteger(port) && port > 0 && port !== 22 ? port : null,
    keyFile: keyFile ? resolve(keyFile) : null,
  };
}

export const vmPlace: AppSandboxPlace<VmSetting> = {
  id: "ssh",
  label: "Your VM",
  inSettings: true,
  options: OPTIONS,
  target(input) {
    const endpoint = vmEndpoint(input, input.hostKeys);
    if (!endpoint) return undefined;
    const { host, port, user, privateKey } = endpoint;
    return { key: JSON.stringify([host, port, user, privateKey]), machine: sshMachine(endpoint) };
  },
  setupHint: (input) =>
    vmHost(input) ? undefined : "Set the sandbox host in Settings → Features.",
  publicKey: vmPublicKey,
  editor: vmEditor,
  prepare: writeVmPublicKey,
};
