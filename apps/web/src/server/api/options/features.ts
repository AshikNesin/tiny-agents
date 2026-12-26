import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { Boom } from "@groot/core/errors";
import { users } from "@groot/core/database/schema";
import { db, kv } from "../../db";
import type { AppEnv } from "../../env";
import { option, saveSetting, type Restart } from "./options";
import type { FeatureName, Features, FeatureSwitchView } from "../../../shared/api/options";

const ROW_PREFIX = "FEATURE:";
const SEEDED = `${ROW_PREFIX}seeded`;
const LEGACY_SANDBOX_HOST = "tiny-agents-vm";

interface FeatureSwitch {
  title: string;
  description: string;
  needs?: FeatureName;
  restarts: readonly Restart[];
}

const SWITCHES: Record<FeatureName, FeatureSwitch> = {
  sandbox: {
    title: "Sandbox",
    description:
      "Bots run commands, use files and the terminal on the place you choose: a VM you connect, or a machine a plugin offers. Code needs it too; Code starts or stops after a restart.",
    restarts: ["sandbox", "browser", "computer", "capabilities"],
  },
  browser: {
    title: "Browser",
    description:
      "Bots open and use web pages. Without the sandbox, Chromium must be installed on this server and needs a lot of memory.",
    restarts: ["browser", "computer", "capabilities"],
  },
  computer: {
    title: "Computer",
    description: "A desktop on the sandbox that bots see and click.",
    needs: "sandbox",
    restarts: ["browser", "computer", "capabilities"],
  },
  webSearch: {
    title: "Web search",
    description: "Bots search and read the web through TinyFish.",
    restarts: ["capabilities"],
  },
  voice: {
    title: "Voice input",
    description:
      "A mic button in the composers. The first use downloads a speech model of about 730 MB.",
    restarts: ["capabilities"],
  },
  voiceCalls: {
    title: "Voice calls",
    description:
      "Talk to a bot in real time over OpenAI GPT-Live while it works in the chat. Uses your own OpenAI account.",
    restarts: [],
  },
};

export const FEATURE_NAMES = Object.keys(SWITCHES) as FeatureName[];

function saved(name: FeatureName): boolean {
  const row = db
    .select({ value: kv.value })
    .from(kv)
    .where(eq(kv.key, ROW_PREFIX + name))
    .get();
  return row ? parseJson(`feature ${name}`, row.value, z.boolean()) : false;
}

export function featureOn(name: FeatureName): boolean {
  const needs = SWITCHES[name].needs;
  return saved(name) && (needs === undefined || featureOn(needs));
}

export function featureRestarts(name: FeatureName): readonly Restart[] {
  return SWITCHES[name].restarts;
}

export function featureSwitches(): FeatureSwitchView[] {
  return FEATURE_NAMES.map((name) => {
    const { title, description, needs } = SWITCHES[name];
    return { name, title, description, needs: needs ?? null };
  });
}

export function features(): Features {
  return Object.fromEntries(FEATURE_NAMES.map((name) => [name, featureOn(name)])) as Features;
}

function write(key: string, value: string): void {
  db.insert(kv)
    .values({ key, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
}

export function setFeature(name: FeatureName, on: boolean): void {
  const needs = SWITCHES[name].needs;
  if (on && needs !== undefined && !featureOn(needs)) {
    const { title } = SWITCHES[needs];
    throw Boom.conflict(`${SWITCHES[name].title} needs ${title}. Turn on ${title} first.`);
  }
  write(ROW_PREFIX + name, JSON.stringify(on));
}

export function isFeatureName(value: string): value is FeatureName {
  return (FEATURE_NAMES as readonly string[]).includes(value);
}

export function seedFeatures(env: AppEnv): void {
  db.transaction(() => seedOnce(env));
}

function seedOnce(env: AppEnv): void {
  const claimed = db
    .insert(kv)
    .values({ key: SEEDED, value: "true", expiresAt: null })
    .onConflictDoNothing()
    .run();
  if (claimed.changes === 0) return;
  const existing = db.select({ id: users.id }).from(users).limit(1).get() !== undefined;
  if (!existing) return;
  const microvm = env.SANDBOX_PROVIDER === "microvm";
  const legacyHost = !microvm && !env.SANDBOX_HOST && env.NODE_ENV === "production";
  if (legacyHost) saveSetting("sandboxHost", { env: "SANDBOX_HOST" }, LEGACY_SANDBOX_HOST, env);
  const sandbox = microvm || Boolean(env.SANDBOX_HOST) || legacyHost;
  const on: Features = {
    sandbox,
    browser: true,
    computer: sandbox,
    webSearch: Boolean(option("tinyfishApiKey", env)?.trim()),
    voice: true,
    voiceCalls: false,
  };
  for (const name of FEATURE_NAMES) write(ROW_PREFIX + name, JSON.stringify(on[name]));
}
