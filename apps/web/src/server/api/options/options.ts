import { and, eq, like } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { parseEgressList } from "@tiny-agents/agent";
import { parseDesktopSize, parseExtraPackages } from "@tiny-agents/sandbox/computer";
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
import {
  isOptionKey,
  OPTION_KEYS,
  type OptionKey,
  type OptionView,
  type PlaceSocket,
} from "../../../shared/api/options";

export type EnvName = {
  [K in keyof AppEnv]: AppEnv[K] extends string | undefined ? K : never;
}[keyof AppEnv];

export interface OptionDef {
  env?: EnvName;
  secret?: true;
  problem?: (value: string) => string | undefined;
}

export interface PlaceOptionDef extends OptionDef {
  label: string;
  hint: string;
  placeholder?: string;
}

export interface PlaceOption extends PlaceOptionDef {
  place: string;
  socket: PlaceSocket;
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
  sandboxEgressAllowlist: {
    env: "SANDBOX_EGRESS_ALLOWLIST",
    problem: (value) => {
      const { invalid } = parseEgressList(value);
      return invalid.length > 0
        ? `These aren't hosts, IPs or CIDRs: ${invalid.join(", ")}`
        : undefined;
    },
  },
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

function coreDef(key: OptionKey): OptionDef {
  return OPTIONS[key];
}

const binding = (key: string): SecretBinding => ({
  purpose: "option",
  record: key,
  field: "value",
});

function stored(key: string, def: OptionDef): string | undefined {
  const row = db
    .select({ value: kv.value })
    .from(kv)
    .where(eq(kv.key, ROW_PREFIX + key))
    .get();
  if (!row) return undefined;
  const text = parseJson(`option ${key}`, row.value, z.string());
  return def.secret ? open(text, binding(key)) : text;
}

function write(key: string, text: string): void {
  const value = JSON.stringify(text);
  db.insert(kv)
    .values({ key: ROW_PREFIX + key, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
}

function envValue(def: OptionDef, env: AppEnv): string | undefined {
  const name = def.env;
  return name ? env[name] : undefined;
}

export function hasStoredOption(key: string): boolean {
  return Boolean(
    db
      .select({ key: kv.key })
      .from(kv)
      .where(eq(kv.key, ROW_PREFIX + key))
      .get(),
  );
}

export function option(key: OptionKey, env: AppEnv = appEnv()): string | undefined {
  return readSetting(key, coreDef(key), env);
}

export function readSetting(
  key: string,
  def: OptionDef,
  env: AppEnv = appEnv(),
): string | undefined {
  return envValue(def, env) ?? safeStored(key, def);
}

export function settingView(
  key: string,
  def: OptionDef,
  env: AppEnv,
  field: PlaceOption | null = null,
): OptionView {
  const fromEnv = envValue(def, env);
  const secret = def.secret === true;
  const value = fromEnv ?? safeStored(key, def);
  return {
    key,
    secret,
    value: secret ? null : (value ?? null),
    set: value !== undefined,
    env: fromEnv !== undefined ? (def.env ?? null) : null,
    field: field && {
      socket: field.socket,
      place: field.place,
      label: field.label,
      hint: field.hint,
      placeholder: field.placeholder ?? null,
    },
  };
}

function safeStored(key: string, def: OptionDef): string | undefined {
  try {
    return stored(key, def);
  } catch (error) {
    return unreadableAsUnset(key, error);
  }
}

function unreadableAsUnset(key: string, error: unknown): undefined {
  if (!(error instanceof SecretLockedError)) throw error;
  logger.warn({ key, reason: error.reason }, "A saved setting can't be read; re-enter it");
  return undefined;
}

export function listOptions(env: AppEnv = appEnv()): OptionView[] {
  return OPTION_KEYS.map((key) => settingView(key, coreDef(key), env));
}

export function saveOption(key: OptionKey, raw: string, env: AppEnv = appEnv()): void {
  saveSetting(key, coreDef(key), raw, env);
}

export function saveSetting(
  key: string,
  def: OptionDef,
  raw: string,
  env: AppEnv = appEnv(),
): void {
  if (envValue(def, env) !== undefined) {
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

function sealed(key: string, value: string): string {
  try {
    return seal(value, binding(key));
  } catch (error) {
    if (error instanceof SecretLockedError)
      throw Boom.badRequest(`${error.message} Set SECRETS_KEY to save keys.`);
    throw error;
  }
}

export function resealOptions(extra: ReadonlyMap<string, OptionDef>): {
  resealed: number;
  skipped: string[];
} {
  const rows = db
    .select({ key: kv.key, value: kv.value })
    .from(kv)
    .where(like(kv.key, `${ROW_PREFIX}%`))
    .all();
  const skipped: string[] = [];
  let resealed = 0;
  for (const row of rows) {
    const key = row.key.slice(ROW_PREFIX.length);
    const def = isOptionKey(key) ? coreDef(key) : extra.get(key);
    if (!def?.secret) continue;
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

function unreadableKey(key: string, error: unknown): string {
  if (!(error instanceof SecretLockedError) || error.reason === "weak_key") throw error;
  return key;
}
