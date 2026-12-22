import { z } from "zod";
import { createNamespaceKv } from "@groot/core/kv";
import { parseJson } from "@tiny-agents/std";
import {
  FIXES_PER_DAY_MAX,
  SELF_HEAL_INTERVALS,
  type SelfHealSettings,
} from "../../../shared/api/self-heal";
import { option, readSetting, saveSetting } from "../options/options";

const KEY = "selfHeal";
const BUILDS_KEPT = 20;

export const settingsSchema = z.object({
  enabled: z.boolean(),
  intervalMinutes: z.literal(SELF_HEAL_INTERVALS),
  sendFixes: z.boolean(),
  mergeFixes: z.boolean(),
  fixesPerDay: z.number().int().min(1).max(FIXES_PER_DAY_MAX),
  repo: z
    .string()
    .trim()
    .regex(/^[\w.-]+\/[\w.-]+$/, "Enter the repository as owner/name."),
});

export function t3codeConnected(): boolean {
  return [option("t3codeUrl"), option("t3codeToken"), option("t3codeOrchestratorThread")].every(
    (value) => Boolean(value?.trim()),
  );
}

export function selfHealSettings(): SelfHealSettings {
  const saved = readSetting(KEY, {});
  if (saved !== undefined) return parseJson(`option ${KEY}`, saved, settingsSchema);
  return {
    enabled: t3codeConnected(),
    intervalMinutes: 30,
    sendFixes: true,
    mergeFixes: true,
    fixesPerDay: 3,
    repo: "AshikNesin/tiny-agents",
  };
}

export function saveSelfHealSettings(settings: SelfHealSettings): void {
  saveSetting(KEY, {}, JSON.stringify(settings));
}

export interface Build {
  build: string;
  at: number;
}

export interface SelfHealStatus {
  lastRunAt: number | null;
  modelMissed: number;
  t3DownSince: number | null;
  t3DownTold: boolean;
  builds: Build[];
}

const EMPTY: SelfHealStatus = {
  lastRunAt: null,
  modelMissed: 0,
  t3DownSince: null,
  t3DownTold: false,
  builds: [],
};

const store = () => createNamespaceKv("SELF_HEAL");

export async function readStatus(): Promise<SelfHealStatus> {
  return { ...EMPTY, ...(await store().get<Partial<SelfHealStatus>>("status")) };
}

export async function updateStatus(change: Partial<SelfHealStatus>): Promise<void> {
  await store().set("status", { ...(await readStatus()), ...change });
}

export async function noteBuild(build: string | null, now: Date): Promise<void> {
  if (!build) return;
  const { builds } = await readStatus();
  if (builds.at(-1)?.build === build) return;
  await updateStatus({ builds: [...builds, { build, at: now.getTime() }].slice(-BUILDS_KEPT) });
}

export const ignoredCount = async () => (await store().get<number>("ignored")) ?? 0;

export async function addIgnored(count: number): Promise<void> {
  if (count > 0) await store().set("ignored", (await ignoredCount()) + count);
}
