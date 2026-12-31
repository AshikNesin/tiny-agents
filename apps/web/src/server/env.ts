import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { config } from "@groot/core/config";
import { env, envSchema } from "@groot/core/env";
import {
  platformKeychainDriver,
  resolveMasterKeyCascade,
  setMasterKeyCustody,
} from "./crypto/master-key-store";

const appEnvSchema = z.object({
  NODE_ENV: envSchema.shape.NODE_ENV,
  DATABASE_URL: z.string().optional(),
  ORIGIN: z.string().optional(),
  RP_ID: z.string().optional(),
  JWT_SECRET_KEY: z.string().optional(),
  ADMIN_AUTH_KEY: z.string().optional(),
  SECRETS_KEY: z.string().optional(),
  SECRETS_KEY_PREVIOUS: z.string().optional(),
  SECRETS_DISABLE_OS_KEYCHAIN: z.string().optional(),
  SANDBOX_HOST: z.string().optional(),
  SANDBOX_PORT: z.string().optional(),
  SANDBOX_USER: z.string().optional(),
  SANDBOX_SSH_KEY: z.string().optional(),
  SANDBOX_SSH_KEY_FILE: z.string().optional(),
  SANDBOX_PUBLIC_KEY_FILE: z.string().optional(),
  SANDBOX_EGRESS_ALLOWLIST: z.string().optional(),
  SANDBOX_PROVIDER: z.enum(["ssh", "microvm"]).optional(),
  SANDBOX_MICROVM_IMAGE: z.string().optional(),
  SANDBOX_MICROVM_IMAGE_VERSION: z.string().optional(),
  SANDBOX_MICROVM_REGION: z.string().optional(),
  SANDBOX_MICROVM_EGRESS_CONNECTOR: z.string().optional(),
  SANDBOX_MICROVM_ROLE_ARN: z.string().optional(),
  SANDBOX_AWS_AUTH: z.enum(["oidc", "default"]).optional(),
  SANDBOX_OIDC_ISSUER: z.url().optional(),
  BROWSER_PROVIDER: z.string().optional(),
  BROWSER_EXECUTABLE_PATH: z.string().optional(),
  BROWSER_CDP_URL: z.string().optional(),
  BROWSER_CDP_TOKEN: z.string().optional(),
  BROWSER_PROFILES_DIR: z.string().optional(),
  BROWSER_SCALE: z.string().optional(),
  BROWSER_ALLOWED_PRIVATE_HOSTS: z.string().optional(),
  BROWSER_LOCALE: z.string().optional(),
  VOICE_INPUT_LANGUAGE: z.string().optional(),
  BROWSER_TIMEZONE: z.string().optional(),
  COMPUTER_DESKTOP_SIZE: z.string().optional(),
  COMPUTER_EXTRA_PACKAGES: z.string().optional(),
  TINYFISH_API_KEY: z.string().optional(),
  PUSHOVER_API_TOKEN: z.string().optional(),
  PUSHOVER_USER_KEY: z.string().optional(),
  RP_NAME: z.string().optional(),
  TZ: z.string().optional(),
  TINY_AGENTS_FAUX_TOKENS_PER_SECOND: z.string().optional(),
  DATA_DIR: z.string().optional(),
  AGENT_DB_PATH: z.string().optional(),
  OP_SERVICE_ACCOUNT_TOKEN: z.string().optional(),
  OP_SERVICE_ACCOUNT_ADMIN_TOKEN: z.string().optional(),
  OP_VAULT_ID: z.string().optional(),
  TINY_AGENTS_FAUX: z.string().optional(),
  CODEMODE_INLINE_TOKENS: z.coerce.number().int().min(0).optional(),
  TINY_AGENTS_FIXED_NOW: z.string().optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().optional(),
  ANDROID_APP_CERT_SHA256: z.string().optional(),
  ANDROID_APP_PACKAGE: z.string().optional(),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
  OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: z.string().optional(),
  OTEL_EXPORTER_OTLP_HEADERS: z.string().optional(),
  OTEL_EXPORTER_OTLP_LOGS_HEADERS: z.string().optional(),
  OTEL_EXPORTER_OTLP_PROTOCOL: z.string().optional(),
  OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: z.string().optional(),
  OTEL_LOGS_EXPORTER: z.string().optional(),
});

declare const READ_THROUGH_APP_ENV: unique symbol;

export type AppEnv = z.infer<typeof appEnvSchema> & { readonly [READ_THROUGH_APP_ENV]: true };

const unquoted = (value: string) =>
  value
    .trim()
    .replace(/^(['"])([\s\S]*)\1$/, "$2")
    .trim();

export function appEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const cleaned = Object.fromEntries(
    Object.entries(source).flatMap(([key, value]) => {
      const read = typeof value === "string" ? unquoted(value) : "";
      return read === "" ? [] : [[key, read]];
    }),
  );
  return appEnvSchema.parse(cleaned) as AppEnv;
}

export function productionDataDir(
  source: Record<string, string | undefined> = process.env,
): string {
  return appEnv(source).DATA_DIR ?? "/data";
}

export function ownerPluginsDir(read: AppEnv = appEnv()): string {
  if (read.NODE_ENV === "production") return `${read.DATA_DIR ?? "/data"}/plugins`;
  return `${read.DATA_DIR ?? "./data"}/plugins`;
}

export function browserProfilesDir(read: AppEnv = appEnv()): string {
  if (read.BROWSER_PROFILES_DIR) return read.BROWSER_PROFILES_DIR;
  if (read.NODE_ENV === "production") return `${read.DATA_DIR ?? "/data"}/browser-profiles`;
  return "./data/browser-profiles";
}

export function agentDbPath(source: Record<string, string | undefined> = process.env): string {
  const raw = appEnv(source).AGENT_DB_PATH;
  if (raw) return raw.startsWith("file:") ? raw.slice(5) : raw;
  if (env.NODE_ENV === "production") return `${productionDataDir(source)}/agent.db`;
  if (env.NODE_ENV === "test") return "./tmp/agent-test.db";
  return "./data/agent.db";
}

export function fauxMode(): boolean {
  return appEnv().TINY_AGENTS_FAUX === "1";
}

const GENERATED_SECRETS = {
  production: ["JWT_SECRET_KEY", "ADMIN_AUTH_KEY", "SECRETS_KEY"],
  development: ["SECRETS_KEY"],
  test: [],
} as const;

function secretsDir(read: AppEnv, env: NodeJS.ProcessEnv): string {
  const database = read.DATABASE_URL?.replace(/^file:/, "");
  if (database && database !== ":memory:") return path.dirname(database);
  return read.NODE_ENV === "production" ? productionDataDir(env) : (read.DATA_DIR ?? "./data");
}

function readSaved(file: string): Record<string, string> {
  return existsSync(file)
    ? parseJson(file, readFileSync(file, "utf8"), z.record(z.string(), z.string()))
    : {};
}

function writeSaved(file: string, saved: Record<string, string>): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 });
  renameSync(next, file);
}

function savedFile(read: AppEnv, env: NodeJS.ProcessEnv): string {
  return path.join(secretsDir(read, env), "secrets.json");
}

export function secretsFile(env: NodeJS.ProcessEnv = process.env): string {
  return savedFile(appEnv(env), env);
}

export function applyGeneratedSecrets(env: NodeJS.ProcessEnv = process.env): void {
  const read = appEnv(env);
  if (read.SECRETS_KEY) setMasterKeyCustody("env");
  const missing = GENERATED_SECRETS[read.NODE_ENV].filter((name) => !read[name]);
  if (missing.length === 0) return;
  const file = savedFile(read, env);
  const saved = readSaved(file);
  let dirty = false;
  const disableKeychain = read.NODE_ENV === "test" || read.SECRETS_DISABLE_OS_KEYCHAIN === "1";
  const driver = disableKeychain ? undefined : platformKeychainDriver(path.dirname(file));

  for (const name of missing) {
    if (name === "SECRETS_KEY") {
      const resolved = resolveMasterKeyCascade({
        envKey: read.SECRETS_KEY,
        disableKeychain,
        driver,
        readFileKey: () => saved.SECRETS_KEY,
        writeFileKey: (key) => {
          saved.SECRETS_KEY = key;
          dirty = true;
        },
        generateKey: () => randomBytes(32).toString("base64"),
      });
      env.SECRETS_KEY = resolved.key;
      continue;
    }
    if (!saved[name]) {
      saved[name] = randomBytes(32).toString("base64");
      dirty = true;
    }
    env[name] = saved[name];
  }

  if (dirty) writeSaved(file, saved);
  if (existsSync(file)) chmodSync(file, 0o600);
}

export function applySavedOrigin(env: NodeJS.ProcessEnv = process.env): void {
  const read = appEnv(env);
  if (read.ORIGIN || read.NODE_ENV !== "production") return;
  const saved = readSaved(savedFile(read, env)).ORIGIN;
  if (saved) env.ORIGIN = saved;
}

function browserOrigin(header: string | undefined): URL | undefined {
  if (!header || !URL.canParse(header)) return undefined;
  const url = new URL(header);
  return url.protocol === "https:" || url.protocol === "http:" ? url : undefined;
}

interface SetupRequest {
  origin: string | undefined;
  hosts: (string | undefined)[];
}

function reportUnsavedOrigin(origin: string, error: unknown): void {
  console.error(
    `ORIGIN ${origin} is in use but can't be saved (${(error as Error).message}). ` +
      "Set ORIGIN in the environment to keep it after a restart.",
  );
}

export function learnOrigin(request: SetupRequest, source: NodeJS.ProcessEnv = process.env): void {
  const read = appEnv(source);
  const url = browserOrigin(request.origin);
  if (read.ORIGIN || read.NODE_ENV !== "production" || !url) return;
  if (!request.hosts.includes(url.host)) return;
  const file = savedFile(read, source);
  try {
    writeSaved(file, { ...readSaved(file), ORIGIN: url.origin });
  } catch (error) {
    reportUnsavedOrigin(url.origin, error);
  }
  source.ORIGIN = url.origin;
  env.ORIGIN = url.origin;
  if (!read.RP_ID) env.RP_ID = url.hostname;
  config.passkey = { ...config.passkey, origin: url.origin, rpId: env.RP_ID };
}

export function hostRelease(from: NodeJS.ProcessEnv): string | undefined {
  const commit = from.SOURCE_COMMIT || from.SOURCE_VERSION;
  return commit ? `tiny-agents@${commit.slice(0, 7)}` : undefined;
}
