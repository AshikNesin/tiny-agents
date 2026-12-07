import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createNamespaceKv } from "@groot/core/kv";
import { fromWebToken, type FromWebTokenInit } from "@aws-sdk/credential-provider-web-identity";
import {
  createMemoryHostKeyStore,
  createSandboxConnection,
  type HostKeyStore,
  type SandboxConnection,
  type SandboxMachine,
  type SshEndpoint,
  generateSshKey,
  sshMachine,
  sshPublicKey,
} from "@tiny-agents/sandbox";
import {
  microvmAwsApi,
  microvmMachine,
  openWebSocketStream,
  type MicrovmAwsOptions,
  type MicrovmRecord,
  type MicrovmRecordStore,
} from "@tiny-agents/sandbox/microvm";
import { instaboxHttpApi, instaboxMachine } from "@tiny-agents/sandbox/instabox";
import { appEnv, type AppEnv } from "../../env";
import { app } from "../../app-root";
import { featureOn } from "../options/features";
import { hasStoredOption, option, saveOption } from "../options/options";
import { secretKeyProblem } from "../../crypto/secret-box";
import { OIDC_SANDBOX_SUBJECT, oidcIssuer, signOidcToken } from "../system/oidc";

type SandboxProvider = "ssh" | "microvm" | "instabox";

function sandboxProvider(env: AppEnv = appEnv()): SandboxProvider {
  const chosen = option("sandboxProvider", env);
  return chosen === "microvm" || chosen === "instabox" ? chosen : "ssh";
}

export function sandboxHost(env: AppEnv = appEnv()): string | undefined {
  if (!featureOn("sandbox") || sandboxProvider(env) !== "ssh") return undefined;
  return option("sandboxHost", env);
}

function sandboxHostKeys(): HostKeyStore {
  const root = app();
  if (root.sandboxHostKeys) return root.sandboxHostKeys;
  try {
    const kv = createNamespaceKv("SANDBOX");
    root.sandboxHostKeys = {
      async get(host) {
        return (await kv.get<string>(host)) ?? undefined;
      },
      async set(host, hash) {
        await kv.set(host, hash);
      },
    };
  } catch {
    root.sandboxHostKeys = createMemoryHostKeyStore();
  }
  return root.sandboxHostKeys;
}

export function sandboxPrivateKey(env: AppEnv = appEnv()): string | undefined {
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
  const saved = option("sandboxSshKey", env);
  if (saved) return `${saved}\n`;
  if (hasStoredOption("sandboxSshKey")) return undefined;
  const sealing = appEnv().SECRETS_KEY;
  if (!sealing || secretKeyProblem(sealing)) return undefined;
  const made = generateSshKey();
  saveOption("sandboxSshKey", made, env);
  return made;
}

export function sandboxPublicKey(env: AppEnv = appEnv()): string | null {
  if (sandboxProvider(env) !== "ssh") return null;
  const key = sandboxPrivateKey(env);
  return (key && sshPublicKey(key)) ?? null;
}

export function writeSandboxPublicKey(env: AppEnv = appEnv()): void {
  const file = env.SANDBOX_PUBLIC_KEY_FILE;
  const key = file ? sandboxPublicKey(env) : null;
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

export function sandboxEndpoint(env: AppEnv = appEnv()): SshEndpoint | undefined {
  const host = sandboxHost(env);
  if (!host) return undefined;
  const port = option("sandboxPort", env);
  return {
    host,
    port: port ? Number(port) : undefined,
    user: option("sandboxUser", env),
    hostKeys: sandboxHostKeys(),
    privateKey: sandboxPrivateKey(env),
  };
}

export function sandboxConfigured(env: AppEnv = appEnv()): boolean {
  if (sandboxProvider(env) !== "ssh") return featureOn("sandbox");
  return Boolean(sandboxHost(env));
}

interface MicrovmSettings {
  region: string;
  image: string;
  imageVersion?: string;
  egressConnectors?: string[];
  user?: string;
  auth: "oidc" | "default";
  roleArn?: string;
  issuer?: string;
}

export function microvmSettings(env: AppEnv = appEnv()): MicrovmSettings {
  const missing = (name: string) =>
    new Error(`SANDBOX_PROVIDER=microvm needs ${name}. See docs/reference/config.md.`);
  const region = env.SANDBOX_MICROVM_REGION;
  const image = env.SANDBOX_MICROVM_IMAGE;
  if (!region) throw missing("SANDBOX_MICROVM_REGION");
  if (!image) throw missing("SANDBOX_MICROVM_IMAGE");
  const auth = env.SANDBOX_AWS_AUTH ?? "oidc";
  const roleArn = env.SANDBOX_MICROVM_ROLE_ARN;
  if (auth === "oidc" && !roleArn)
    throw missing("SANDBOX_MICROVM_ROLE_ARN (or SANDBOX_AWS_AUTH=default)");
  const egress = env.SANDBOX_MICROVM_EGRESS_CONNECTOR;
  return {
    region,
    image,
    imageVersion: env.SANDBOX_MICROVM_IMAGE_VERSION,
    egressConnectors: egress ? [egress] : undefined,
    user: option("sandboxUser", env),
    auth,
    roleArn,
    issuer: oidcIssuer(env),
  };
}

type RoleAssumer = FromWebTokenInit["roleAssumerWithWebIdentity"];

export function sandboxAwsCredentials(
  settings: MicrovmSettings,
  roleAssumerWithWebIdentity?: RoleAssumer,
): MicrovmAwsOptions["credentials"] {
  if (settings.auth === "default") return undefined;
  const { roleArn, issuer, region } = settings;
  if (!roleArn || !issuer) throw new Error("OIDC sign-in needs a role ARN and an issuer.");
  return async () =>
    fromWebToken({
      roleArn,
      roleSessionName: "tiny-agents-sandbox",
      webIdentityToken: await signOidcToken(issuer, OIDC_SANDBOX_SUBJECT),
      clientConfig: { region },
      roleAssumerWithWebIdentity,
    })();
}

const MICROVM_RECORD = "microvm";

function microvmRecords(): MicrovmRecordStore {
  const store = createNamespaceKv("SANDBOX");
  return {
    get: () => store.get<MicrovmRecord>(MICROVM_RECORD),
    set: (record) => store.set(MICROVM_RECORD, record),
  };
}

function logReplacedMicrovm(previousId: string, nextId: string): void {
  console.warn(
    `[sandbox] MicroVM ${previousId} is near its 8-hour limit; new sandbox work runs on ${nextId}. ` +
      "Files, browser logins and terminal tabs on the old VM are not carried over.",
  );
}

function misconfiguredMachine(label: string, error: Error): SandboxMachine {
  return {
    label,
    ready: () => Promise.reject(error),
    dial: () => Promise.reject(error),
  };
}

function settingsOrProblem<T>(read: () => T): T | Error {
  try {
    return read();
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
}

interface InstaboxSettings {
  apiKey: string;
  name: string;
  templateId?: string;
}

const INSTABOX_MACHINE_NAME = "tiny-agents";

export function instaboxSettings(env: AppEnv = appEnv()): InstaboxSettings {
  const apiKey = option("sandboxInstaboxApiKey", env);
  if (!apiKey) {
    throw new Error(
      "The sandbox runs on Instabox but has no API key. Add it in Settings → Features → Sandbox.",
    );
  }
  return {
    apiKey,
    name: option("sandboxInstaboxMachine", env) ?? INSTABOX_MACHINE_NAME,
    templateId: option("sandboxInstaboxTemplate", env),
  };
}

function sandboxMachine(env: AppEnv): { key: string; machine: SandboxMachine } | undefined {
  if (!featureOn("sandbox")) return undefined;
  if (sandboxProvider(env) === "microvm") {
    const settings = settingsOrProblem(() => microvmSettings(env));
    if (settings instanceof Error) {
      return {
        key: JSON.stringify(["microvm", settings.message]),
        machine: misconfiguredMachine("aws-lambda-microvm", settings),
      };
    }
    const machine = microvmMachine({
      api: microvmAwsApi({ ...settings, credentials: sandboxAwsCredentials(settings) }),
      records: microvmRecords(),
      openStream: openWebSocketStream,
      user: settings.user,
      hostKeys: sandboxHostKeys(),
      onReplaced: logReplacedMicrovm,
    });
    return { key: JSON.stringify(["microvm", settings]), machine };
  }
  if (sandboxProvider(env) === "instabox") {
    const settings = settingsOrProblem(() => instaboxSettings(env));
    if (settings instanceof Error) {
      return {
        key: JSON.stringify(["instabox", settings.message]),
        machine: misconfiguredMachine("instabox", settings),
      };
    }
    const machine = instaboxMachine({
      api: instaboxHttpApi({ apiKey: settings.apiKey }),
      name: settings.name,
      templateId: settings.templateId,
    });
    return { key: JSON.stringify(["instabox", settings]), machine };
  }
  const endpoint = sandboxEndpoint(env);
  if (!endpoint) return undefined;
  const { host, port, user, privateKey } = endpoint;
  return { key: JSON.stringify([host, port, user, privateKey]), machine: sshMachine(endpoint) };
}

export function sandboxConnection(env: AppEnv = appEnv()): SandboxConnection | undefined {
  const connections = app().sandboxConnections;
  const target = sandboxMachine(env);
  if (!target) return undefined;
  let connection = connections.get(target.key);
  if (!connection) {
    connection = createSandboxConnection(target.machine);
    connections.set(target.key, connection);
  }
  return connection;
}

export function closeSandboxConnections(): void {
  const connections = app().sandboxConnections;
  for (const connection of connections.values()) connection.close();
  connections.clear();
}

export function resetSandboxHostKeysForTests(): void {
  app().sandboxHostKeys = undefined;
  app().sandboxKeyFiles.clear();
  closeSandboxConnections();
}
