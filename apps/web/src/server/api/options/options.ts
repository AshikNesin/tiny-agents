import { and, eq, like } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { parseEgressList } from "@tiny-agents/agent";
import { parseDesktopSize, parseExtraPackages } from "@tiny-agents/sandbox/computer";
import { sshPublicKey } from "@tiny-agents/sandbox";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { db, kv } from "../../db";
import { appEnv, type AppEnv } from "../../env";
import {
  needsReseal,
  open,
  seal,
  SecretLockedError,
  type SecretBinding,
} from "../../crypto/secret-box";
import { OPTION_KEYS, type OptionKey, type OptionView } from "../../../shared/api/options";

type EnvName = {
  [K in keyof AppEnv]: AppEnv[K] extends string | undefined ? K : never;
}[keyof AppEnv];

interface OptionDef {
  env?: EnvName;
  secret?: true;
  problem?: (value: string) => string | undefined;
}

export function isLocale(value: string): boolean {
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const timeZoneProblem = (value: string) =>
  isTimeZone(value) ? undefined : `"${value}" is not a time zone, e.g. Asia/Kolkata.`;

const oneWord = (what: string) => (value: string) =>
  /^[^\s]+$/.test(value) ? undefined : `"${value}" is not ${what}: remove the spaces.`;

const SETTINGS_PROVIDERS = ["ssh", "instabox"];

const OPTIONS: Record<OptionKey, OptionDef> = {
  pushoverApiToken: { env: "PUSHOVER_API_TOKEN", secret: true },
  pushoverUserKey: { env: "PUSHOVER_USER_KEY", secret: true },
  tinyfishApiKey: { env: "TINYFISH_API_KEY", secret: true },
  browserAllowedPrivateHosts: { env: "BROWSER_ALLOWED_PRIVATE_HOSTS" },
  browserLocale: {
    env: "BROWSER_LOCALE",
    problem: (value) => (isLocale(value) ? undefined : `"${value}" is not a language, e.g. en-IN.`),
  },
  browserTimezone: { env: "BROWSER_TIMEZONE", problem: timeZoneProblem },
  sandboxHost: { env: "SANDBOX_HOST", problem: oneWord("a host name") },
  sandboxUser: { env: "SANDBOX_USER", problem: oneWord("a user name") },
  sandboxPort: {
    env: "SANDBOX_PORT",
    problem: (value) =>
      /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 65_535
        ? undefined
        : `"${value}" is not a port, e.g. 22.`,
  },
  sandboxSshKey: {
    env: "SANDBOX_SSH_KEY",
    secret: true,
    problem: (value) =>
      sshPublicKey(value) ? undefined : "This is not an SSH private key without a passphrase.",
  },
  sandboxEgressAllowlist: {
    env: "SANDBOX_EGRESS_ALLOWLIST",
    problem: (value) => {
      const { invalid } = parseEgressList(value);
      return invalid.length > 0
        ? `These aren't hosts, IPs or CIDRs: ${invalid.join(", ")}`
        : undefined;
    },
  },
  sandboxProvider: {
    env: "SANDBOX_PROVIDER",
    problem: (value) =>
      SETTINGS_PROVIDERS.includes(value)
        ? undefined
        : `"${value}" is not a place the sandbox runs here: ssh or instabox.`,
  },
  sandboxInstaboxApiKey: {
    secret: true,
    problem: (value) =>
      /^ibk_\S+$/.test(value) ? undefined : "This is not an Instabox API key, which starts ibk_.",
  },
  sandboxInstaboxMachine: {
    problem: (value) =>
      /^[a-z0-9][a-z0-9-]{0,62}$/.test(value)
        ? undefined
        : `"${value}" is not a machine name: lowercase letters, digits and -, starting with a letter or digit.`,
  },
  sandboxInstaboxTemplate: { problem: oneWord("a template") },
  computerDesktopSize: {
    env: "COMPUTER_DESKTOP_SIZE",
    problem: (value) =>
      parseDesktopSize(value).invalid
        ? `"${value}" is not WIDTHxHEIGHT between 640x480 and 1920x1200.`
        : undefined,
  },
  computerExtraPackages: {
    env: "COMPUTER_EXTRA_PACKAGES",
    problem: (value) => {
      const { invalid } = parseExtraPackages(value);
      return invalid.length > 0 ? `These aren't package names: ${invalid.join(", ")}` : undefined;
    },
  },
  timeZone: { problem: timeZoneProblem },
};

const ROW_PREFIX = "OPTION:";

const binding = (key: OptionKey): SecretBinding => ({
  purpose: "option",
  record: key,
  field: "value",
});

function stored(key: OptionKey): string | undefined {
  const row = db
    .select({ value: kv.value })
    .from(kv)
    .where(eq(kv.key, ROW_PREFIX + key))
    .get();
  if (!row) return undefined;
  const text = parseJson(`option ${key}`, row.value, z.string());
  return OPTIONS[key].secret ? open(text, binding(key)) : text;
}

function write(key: OptionKey, text: string): void {
  const value = JSON.stringify(text);
  db.insert(kv)
    .values({ key: ROW_PREFIX + key, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
}

function envValue(key: OptionKey, env: AppEnv): string | undefined {
  const name = OPTIONS[key].env;
  return name ? env[name] : undefined;
}

export function hasStoredOption(key: OptionKey): boolean {
  return Boolean(
    db
      .select({ key: kv.key })
      .from(kv)
      .where(eq(kv.key, ROW_PREFIX + key))
      .get(),
  );
}

export function option(key: OptionKey, env: AppEnv = appEnv()): string | undefined {
  return envValue(key, env) ?? safeStored(key);
}

function view(key: OptionKey, env: AppEnv): OptionView {
  const fromEnv = envValue(key, env);
  const secret = OPTIONS[key].secret === true;
  const value = fromEnv ?? safeStored(key);
  return {
    key,
    secret,
    value: secret ? null : (value ?? null),
    set: value !== undefined,
    env: fromEnv !== undefined ? (OPTIONS[key].env ?? null) : null,
  };
}

function safeStored(key: OptionKey): string | undefined {
  try {
    return stored(key);
  } catch (error) {
    return unreadableAsUnset(key, error);
  }
}

function unreadableAsUnset(key: OptionKey, error: unknown): undefined {
  if (!(error instanceof SecretLockedError)) throw error;
  logger.warn({ key, reason: error.reason }, "A saved setting can't be read; re-enter it");
  return undefined;
}

export function listOptions(env: AppEnv = appEnv()): OptionView[] {
  return OPTION_KEYS.map((key) => view(key, env));
}

export function saveOption(key: OptionKey, raw: string, env: AppEnv = appEnv()): void {
  const def = OPTIONS[key];
  if (envValue(key, env) !== undefined) {
    throw Boom.conflict(
      `${def.env} is set in the server environment. Unset it to change this here.`,
    );
  }
  const value = raw.trim();
  if (value === "") {
    db.delete(kv)
      .where(eq(kv.key, ROW_PREFIX + key))
      .run();
    return;
  }
  const problem = def.problem?.(value);
  if (problem) throw Boom.badRequest(problem);
  write(key, def.secret ? sealed(key, value) : value);
}

function sealed(key: OptionKey, value: string): string {
  try {
    return seal(value, binding(key));
  } catch (error) {
    if (error instanceof SecretLockedError)
      throw Boom.badRequest(`${error.message} Set SECRETS_KEY to save keys.`);
    throw error;
  }
}

export function resealOptions(): { resealed: number; skipped: string[] } {
  const rows = db
    .select({ key: kv.key, value: kv.value })
    .from(kv)
    .where(like(kv.key, `${ROW_PREFIX}%`))
    .all();
  const skipped: string[] = [];
  let resealed = 0;
  for (const row of rows) {
    const key = row.key.slice(ROW_PREFIX.length);
    if (!isOptionKey(key) || !OPTIONS[key].secret) continue;
    const text = parseJson(`option ${key}`, row.value, z.string());
    let next: string;
    try {
      if (!needsReseal(text, "option")) continue;
      next = JSON.stringify(seal(open(text, binding(key)), binding(key)));
    } catch (error) {
      skipped.push(unreadableKey(key, error));
      continue;
    }
    const swapped = db
      .update(kv)
      .set({ value: next })
      .where(and(eq(kv.key, row.key), eq(kv.value, row.value)))
      .run();
    if (swapped.changes > 0) resealed += 1;
  }
  return { resealed, skipped };
}

function unreadableKey(key: OptionKey, error: unknown): OptionKey {
  if (!(error instanceof SecretLockedError) || error.reason === "weak_key") throw error;
  return key;
}

export function isOptionKey(value: string): value is OptionKey {
  return (OPTION_KEYS as readonly string[]).includes(value);
}
