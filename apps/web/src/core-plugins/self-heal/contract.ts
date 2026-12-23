import type { Jsonified } from "../../shared/json";
import type { FixStatus, ProblemState } from "../../shared/machines/self-heal";
import type { CrashReport } from "../../shared/crash-report";
import { endpoint } from "../../shared/api/endpoint";
import type { HandoffThread, PullClaim } from "../../shared/api/handoff-result";

export const SELF_HEAL_INTERVALS = [15, 30, 60, 180, 720] as const;

export const FIXES_PER_DAY_MAX = 20;

export interface SelfHealSettings {
  enabled: boolean;
  intervalMinutes: number;
  sendFixes: boolean;
  mergeFixes: boolean;
  fixesPerDay: number;
  repo: string;
}

export const OWNER_VERDICTS = ["expected", "watching", "setup", "queued"] as const;

export type OwnerVerdict = (typeof OWNER_VERDICTS)[number];

export interface ProblemFix {
  id: string;
  status: FixStatus;
  summary: string | null;
  question: string | null;
  threads: HandoffThread[];
  pullRequests: PullClaim[];
  sentAt: Date;
}

export interface ProblemPlace {
  label: string;
  path: string;
}

export interface ProblemData {
  id: string;
  title: string;
  message: string;
  place: string | null;
  state: ProblemState;
  reason: string | null;
  setting: string | null;
  byOwner: boolean;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  fix: ProblemFix | null;
  seenIn: ProblemPlace[];
}

export type Problem = Jsonified<ProblemData>;

export interface SelfHealData {
  settings: SelfHealSettings;
  t3codeReady: boolean;
  lastRunAt: Date | null;
  modelMissed: number;
  ignored: number;
  problems: ProblemData[];
}

export type SelfHeal = Jsonified<SelfHealData>;

export interface VerdictBody {
  verdict: OwnerVerdict;
}

export interface FixReplyBody {
  text: string;
}

export interface CrashFix {
  id: string;
  status: FixStatus;
  existing: boolean;
  href: string | null;
}

export const selfHealEndpoints = {
  get: endpoint<SelfHeal>()("get", "/self-heal"),
  save: endpoint<SelfHeal, SelfHealSettings>()("put", "/self-heal"),
  run: endpoint<SelfHeal>()("post", "/self-heal/run"),
  verdict: endpoint<SelfHeal, VerdictBody>()("post", "/self-heal/problems/:id/verdict"),
  reply: endpoint<SelfHeal, FixReplyBody>()("post", "/self-heal/fixes/:id/reply"),
  report: endpoint<CrashFix, CrashReport>()("post", "/self-heal/reports"),
  reported: endpoint<CrashFix>()("get", "/self-heal/reports/:id"),
};
