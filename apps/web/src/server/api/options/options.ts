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
  type CoreField,
  type OptionCard,
  type OptionKey,
  type OptionView,
  type PlaceSocket,
} from "../../../shared/api/options";
import { selfStartsProblem } from "../../../shared/checkin";
import { isTimeZone } from "../../../shared/time-zone";
import { speechLanguageProblem } from "../../../shared/speech-languages";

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

export type Restart =
  | "notifications"
  | "sandbox"
  | "browser"
  | "computer"
  | "capabilities"
  | "t3code";

interface CoreOptionDef extends PlaceOptionDef {
  feature: OptionCard;
  restarts: readonly Restart[];
}

export function isLocale(value: string): boolean {
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

const timeZoneProblem = (value: string) =>
  isTimeZone(value) ? undefined : `"${value}" is not a time zone, e.g. Asia/Kolkata.`;

const OPTIONS: Record<OptionKey, CoreOptionDef> = {
  pushoverApiToken: {
    env: "PUSHOVER_API_TOKEN",
    secret: true,
    feature: "notifications",
    restarts: ["notifications"],
    label: "Pushover application token",
    hint: "Make an application on pushover.net and paste its API token.",
  },
  pushoverUserKey: {
    env: "PUSHOVER_USER_KEY",
    secret: true,
    feature: "notifications",
    restarts: ["notifications"],
    label: "Pushover user key",
    hint: "Your user (or group) key from the pushover.net dashboard.",
  },
  tinyfishApiKey: {
    env: "TINYFISH_API_KEY",
    secret: true,
    feature: "webSearch",
    restarts: ["capabilities"],
    label: "TinyFish API key",
    hint: "Turns on web search and web page reading for bots.",
  },
  browserAllowedPrivateHosts: {
    env: "BROWSER_ALLOWED_PRIVATE_HOSTS",
    feature: "browser",
    restarts: ["browser", "capabilities"],
    label: "Private hosts the browser may open",
    hint: "Comma-separated hosts on your own network. Empty blocks all private hosts.",
    placeholder: "router.lan, 192.168.1.10",
  },
  browserLocale: {
    env: "BROWSER_LOCALE",
    problem: (value) => (isLocale(value) ? undefined : `"${value}" is not a language, e.g. en-IN.`),
    feature: "browser",
    restarts: ["browser", "capabilities"],
    label: "Browser language",
    hint: "The language the browser tells sites.",
    placeholder: "en-IN",
  },
  browserTimezone: {
    env: "BROWSER_TIMEZONE",
    problem: timeZoneProblem,
    feature: "browser",
    restarts: ["browser", "capabilities"],
    label: "Browser time zone",
    hint: "The time zone the browser tells sites.",
    placeholder: "Asia/Kolkata",
  },
  sandboxEgressAllowlist: {
    env: "SANDBOX_EGRESS_ALLOWLIST",
    problem: (value) => {
      const { invalid } = parseEgressList(value);
      return invalid.length > 0
        ? `These aren't hosts, IPs or CIDRs: ${invalid.join(", ")}`
        : undefined;
    },
    feature: "sandbox",
    restarts: ["capabilities"],
    label: "Sandbox outbound allowlist",
    hint: "Hosts, IPs or CIDRs that sandbox commands may reach, comma-separated. Empty allows all.",
    placeholder: "github.com, 10.0.0.0/8",
  },
  computerDesktopSize: {
    env: "COMPUTER_DESKTOP_SIZE",
    problem: (value) =>
      parseDesktopSize(value).invalid
        ? `"${value}" is not WIDTHxHEIGHT between 640x480 and 1920x1200.`
        : undefined,
    feature: "computer",
    restarts: ["computer", "capabilities"],
    label: "Desktop size",
    hint: "The size of the bots' desktop, WIDTHxHEIGHT.",
    placeholder: "1280x800",
  },
  computerExtraPackages: {
    env: "COMPUTER_EXTRA_PACKAGES",
    problem: (value) => {
      const { invalid } = parseExtraPackages(value);
      return invalid.length > 0 ? `These aren't package names: ${invalid.join(", ")}` : undefined;
    },
    feature: "computer",
    restarts: ["computer", "capabilities"],
    label: "Extra desktop packages",
    hint: "Debian packages to install on the desktop, comma-separated.",
    placeholder: "libreoffice-calc, gimp",
  },
  timeZone: {
    problem: timeZoneProblem,
    feature: "clock",
    restarts: ["capabilities"],
    label: "Time zone",
    hint: "The time zone bots use for today's date, and routines without their own. Empty uses the server's.",
    placeholder: "Asia/Kolkata",
  },
  selfStartsPerDay: {
    problem: selfStartsProblem,
    feature: "clock",
    restarts: [],
    label: "Turns bots may start on their own each day",
    hint: "Counts a watch's looks, follow-ups and suggestions a bot starts itself, across all bots. Past it they wait for you until tomorrow. Empty uses 20.",
    placeholder: "20",
  },
  t3codeUrl: {
    problem: (value) =>
      /^https?:\/\/\S+$/.test(value)
        ? undefined
        : "Enter a URL that starts with http:// or https://.",
    feature: "t3code",
    restarts: ["t3code"],
    label: "T3 Code server URL",
    hint: "The address of your T3 Code server, or the MCP URL its Settings, Sharing & access copies.",
    placeholder: "https://t3.example.com",
  },
  t3codeToken: {
    secret: true,
    feature: "t3code",
    restarts: ["t3code"],
    label: "T3 Code access token",
    hint: "Filled in by Sign in. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.",
  },
  t3codeOrchestratorThread: {
    problem: (value) =>
      /^\S+$/.test(value) ? undefined : "Enter one T3 Code thread id, with no spaces.",
    feature: "t3code",
    restarts: ["t3code"],
    label: "Orchestrator thread id",
    hint: "The id of the T3 Code thread that takes your coding work, such as your Chief of Staff thread. Every request is queued there and its result comes back as structured output.",
    placeholder: "9ed47e88-af89-4260-a71b-bc0aa0c5456e",
  },
  voiceInputLanguage: {
    env: "VOICE_INPUT_LANGUAGE",
    problem: speechLanguageProblem,
    feature: "voice",
    restarts: [],
    label: "Voice input language",
    hint: "The one language the mic hears, such as en, es, de, hi or zh-Hans; 75 are known. Each new language downloads its own model of about 35 MB. Empty uses English.",
    placeholder: "en",
  },
};

export const HIDDEN_SECRETS: Readonly<Record<string, OptionDef>> = {
  t3codeSignIn: { secret: true },
  otelHeaders: { secret: true },
};

export function readHiddenSecret(key: keyof typeof HIDDEN_SECRETS & string): string | undefined {
  return safeStored(key, HIDDEN_SECRETS[key]!);
}

export function saveHiddenSecret(key: keyof typeof HIDDEN_SECRETS & string, value: string): void {
  saveSetting(key, HIDDEN_SECRETS[key]!, value);
}

const ROW_PREFIX = "OPTION:";

function coreDef(key: OptionKey): CoreOptionDef {
  return OPTIONS[key];
}

export function coreOptionDef(key: string): CoreOptionDef | undefined {
  return isOptionKey(key) ? coreDef(key) : undefined;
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
  core: CoreField | null = null,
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
    core,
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
  return OPTION_KEYS.map((key) => {
    const def = coreDef(key);
    return settingView(key, def, env, null, {
      feature: def.feature,
      label: def.label,
      hint: def.hint,
      placeholder: def.placeholder ?? null,
    });
  });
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

export function resealOptions(defOf: (key: string) => OptionDef | undefined): {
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
    const def = defOf(key);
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
