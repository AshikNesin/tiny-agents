import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { Boom } from "@groot/core/errors";
import { users } from "@groot/core/database/schema";
import { db, kv } from "../../db";
import type { AppEnv } from "../../env";
import { option, saveSetting } from "./options";
import { FEATURE_NAMES, type FeatureName, type Features } from "../../../shared/api/options";

const ROW_PREFIX = "FEATURE:";
const SEEDED = `${ROW_PREFIX}seeded`;
const LEGACY_SANDBOX_HOST = "tiny-agents-vm";

function saved(name: FeatureName): boolean {
  const row = db
    .select({ value: kv.value })
    .from(kv)
    .where(eq(kv.key, ROW_PREFIX + name))
    .get();
  return row ? parseJson(`feature ${name}`, row.value, z.boolean()) : false;
}

export function featureOn(name: FeatureName): boolean {
  if (name === "computer") return saved("computer") && saved("sandbox");
  return saved(name);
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
  if (name === "computer" && on && !saved("sandbox")) {
    throw Boom.conflict("Computer runs on the sandbox. Turn on Sandbox first.");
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
  };
  for (const name of FEATURE_NAMES) write(ROW_PREFIX + name, JSON.stringify(on[name]));
}
