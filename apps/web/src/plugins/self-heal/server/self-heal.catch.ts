import { createHash } from "node:crypto";
import { STOPPED_BEFORE_REPLY } from "@tiny-agents/agent";
import type { LogRecord } from "@groot/core/logger";
import { record as objectOf } from "@tiny-agents/std";

export const OWN_COMPONENT = "self-heal";
export const JUDGE_LABEL = "self-heal judge";

const LEVELS: ReadonlySet<string> = new Set(["warn", "error", "fatal"]);
const FAILED_TURN = "Bot turn failed";
const MESSAGE_MAX = 600;
const STACK_LINES = 10;
const KEY_MAX = 400;

const PLACE_KEYS = ["tool", "plugin", "step", "event", "jobName", "provider"] as const;
const SAMPLE_KEYS = [
  ...PLACE_KEYS,
  "connection",
  "model",
  "conversationId",
  "conversationKind",
  "botId",
  "taskId",
  "routineId",
  "reason",
  "method",
  "statusCode",
] as const;

export interface Sample {
  at: number;
  level: string;
  build: string | null;
  text: string;
  error?: string;
  stack?: string;
  fields: Record<string, string | number | boolean>;
}

export interface Caught {
  fingerprint: string;
  message: string;
  place: string | null;
  urgent: boolean;
  fatal: boolean;
  requestId: string | null;
  sample: Sample;
}

export type Sorted = { kind: "own" | "ignored" } | { kind: "caught"; caught: Caught };

function masked(text: string): string {
  return text
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, "<email>")
    .replace(/\b(https?:\/\/[^\s/"'<>)]+)[^\s"'<>)]*/g, "$1/…")
    .replace(/\+?\d[\d -]{5,}\d/g, "<number>");
}

function normalized(text: string): string {
  return text
    .toLowerCase()
    .replace(/https?:\/\/[^\s"'<>)]+/g, "<url>")
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, "<email>")
    .replace(/\b(?=[a-z_-]*\d)[a-z0-9_-]{12,}\b/g, "<id>")
    .replace(/\d+(\.\d+)?/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, KEY_MAX);
}

function stringOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function errorOf(entry: LogRecord): { name?: string; message?: string; stack?: string } {
  const raw = entry.error ?? entry.err;
  const error = objectOf(raw);
  if (!error) return { message: stringOf(raw) ?? stringOf(entry.errorMessage) };
  return {
    name: stringOf(error.name),
    message: stringOf(error.message),
    stack: stringOf(error.stack),
  };
}

function isOwn(entry: LogRecord): boolean {
  return entry.component === OWN_COMPONENT || entry.label === JUDGE_LABEL;
}

function isExpected(
  entry: LogRecord,
  error: { name?: string; message?: string },
  seenRequest: (id: string) => boolean,
): boolean {
  if (entry.type === "not_found_error" || entry.type === "performance") return true;
  if (error.name === "AbortError" || error.message === STOPPED_BEFORE_REPLY) return true;
  if (typeof entry.statusCode !== "number" || entry.duration === undefined) return false;
  const requestId = stringOf(entry.reqId);
  return entry.statusCode < 500 || (requestId !== undefined && seenRequest(requestId));
}

function routeOf(entry: LogRecord): string | undefined {
  const url = stringOf(entry.url);
  const method = stringOf(entry.method);
  return url && method ? `${method} ${normalized(url)}` : undefined;
}

export function sortRecord(
  entry: LogRecord,
  build: string | null,
  seenRequest: (id: string) => boolean = () => false,
): Sorted {
  if (!LEVELS.has(entry.level) || isOwn(entry)) return { kind: "own" };
  const error = errorOf(entry);
  if (isExpected(entry, error, seenRequest)) return { kind: "ignored" };
  const detail = stringOf(entry.detail);
  const text = error.message ?? (detail ? `${entry.msg}: ${detail}` : entry.msg);
  const places = PLACE_KEYS.flatMap((key) => stringOf(entry[key]) ?? []);
  const place = [...places, routeOf(entry)].filter(Boolean).join(" · ") || null;
  const key = [error.name, normalized(text), error.message && normalized(entry.msg), ...places];
  const fields: Sample["fields"] = {};
  for (const name of SAMPLE_KEYS) {
    const value = entry[name];
    if (typeof value === "string") fields[name] = masked(value).slice(0, 200);
    else if (typeof value === "number" || typeof value === "boolean") fields[name] = value;
  }
  const failedTurn = entry.msg === FAILED_TURN;
  return {
    kind: "caught",
    caught: {
      fingerprint: createHash("sha256").update(key.join("\n")).digest("hex").slice(0, 32),
      message: masked(text).slice(0, MESSAGE_MAX),
      place,
      urgent: failedTurn || entry.level === "fatal",
      fatal: entry.level === "fatal",
      requestId: stringOf(entry.reqId) ?? null,
      sample: {
        at: Date.parse(entry.time),
        level: entry.level,
        build,
        text: masked(entry.msg).slice(0, MESSAGE_MAX),
        ...(error.message ? { error: masked(error.message).slice(0, MESSAGE_MAX) } : {}),
        ...(error.stack
          ? { stack: masked(error.stack.split("\n").slice(0, STACK_LINES).join("\n")) }
          : {}),
        fields,
      },
    },
  };
}

const SAMPLES_KEPT = 3;

export interface Pending extends Caught {
  count: number;
  firstAt: number;
  lastAt: number;
  samples: Sample[];
}

export function newestSamples(before: readonly Sample[], after: readonly Sample[]): Sample[] {
  const all = [...before, ...after];
  const first = all[0];
  return first && all.length > SAMPLES_KEPT ? [first, ...all.slice(1 - SAMPLES_KEPT)] : all;
}
