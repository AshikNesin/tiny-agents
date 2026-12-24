import { z } from "zod";
import { config } from "@groot/core/config";
import { Boom } from "@groot/core/errors";
import { errorText, schemaFor } from "@tiny-agents/std";
import { cleanReport, CRASH_LIMITS, type CrashReport } from "../../../shared/crash-report";
import { handoffLink } from "../../t3code/server/public";
import { OPEN_FIX_STATES } from "../../../shared/machines/self-heal";
import type { ProblemFixRow, ProblemRow } from "../../../server/db";
import type { CrashFix } from "../contract";
import { isT3CodeDown, t3code, t3codeStatus } from "../../t3code/server/public";
import { crashBrief } from "./self-heal.brief";
import { sortRecord, type Caught } from "./self-heal.catch";
import { ownSource, sourceFrames } from "./self-heal.frames";
import { deliver } from "./self-heal.run";
import { selfHealSettings } from "./self-heal.settings";
import {
  claimFix,
  decide,
  fixById,
  fixesOf,
  problemByFingerprint,
  reportOf,
  saveCaught,
  seenSince,
} from "./self-heal.store";

const NEARBY_MS = 5 * 60_000;
const text = (max: number) => z.string().max(max);

export const crashSchema = schemaFor<CrashReport>()(
  z.object({
    name: text(200),
    message: text(5_000),
    stack: text(20_000),
    componentStack: text(20_000),
    route: text(2_000),
    path: text(2_000),
    at: z.iso.datetime(),
    browser: text(1_000),
    viewport: z.string().regex(/^\d{1,5}x\d{1,5}$/),
    plugin: z
      .string()
      .max(64)
      .regex(/^[a-z][a-z0-9-]*$/)
      .nullable(),
    requests: z
      .array(
        z.object({
          method: z.string().regex(/^[A-Z]{3,7}$/),
          path: text(2_000),
          status: z.number().int().min(0).max(599),
        }),
      )
      .max(CRASH_LIMITS.requests),
  }),
);

function caughtOf(report: CrashReport, build: string | null, now: Date): Caught {
  const source = report.plugin ? undefined : ownSource(report.stack, report.componentStack);
  const sorted = sortRecord(
    {
      level: "error",
      time: now.toISOString(),
      msg: "The web app crashed",
      error: { name: report.name, message: report.message, stack: report.stack },
      ...(report.plugin ? { plugin: report.plugin } : {}),
      ...(source ? { webSource: source } : { webPage: report.route }),
    },
    build,
  );
  if (sorted.kind !== "caught") throw Boom.badRequest("This error is not a crash to report");
  return sorted.caught;
}

function fixView(fix: ProblemFixRow, existing: boolean): CrashFix {
  const link = reportOf(fix)?.threads[0]?.link ?? fix.threadLink;
  const { baseUrl } = t3codeStatus();
  return {
    id: fix.id,
    status: fix.status,
    existing,
    href: link ? handoffLink(link, baseUrl).href : null,
  };
}

async function underWay(problem: ProblemRow | undefined): Promise<ProblemFixRow | undefined> {
  if (!problem) return undefined;
  const fix = (await fixesOf([problem.id])).at(-1);
  if (!fix) return undefined;
  const watched = problem.state === "verifying" && fix.status === "done" && !fix.watchUntil;
  return OPEN_FIX_STATES.includes(fix.status) || watched ? fix : undefined;
}

async function send(fix: ProblemFixRow, now: Date): Promise<ProblemFixRow> {
  try {
    await deliver(fix, selfHealSettings().repo, now);
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
  }
  return (await fixById(fix.id)) ?? fix;
}

async function checkT3(): Promise<void> {
  try {
    await t3code().check();
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    throw Boom.upstreamFailed(`Nothing was sent. ${errorText(error)}`);
  }
}

export async function reportCrash(raw: CrashReport, now = new Date()): Promise<CrashFix> {
  const build = config.sentry.release ?? null;
  const clean = cleanReport(raw);
  const named = sourceFrames();
  const report = {
    ...clean,
    stack: named(clean.stack),
    componentStack: named(clean.componentStack),
  };
  const caught = caughtOf(report, build, now);
  const { fingerprint } = caught;
  const known = await underWay(await problemByFingerprint(fingerprint));
  if (!known) await checkT3();
  saveCaught([
    {
      ...caught,
      count: 1,
      firstAt: caught.sample.at,
      lastAt: caught.sample.at,
      samples: [caught.sample],
    },
  ]);
  if (known) return fixView(known.status === "sending" ? await send(known, now) : known, true);

  const nearby = await seenSince(new Date(now.getTime() - NEARBY_MS), fingerprint);
  const brief = crashBrief({ report, nearby, settings: selfHealSettings(), build });
  const caughtNow = async () => (await problemByFingerprint(fingerprint))!;
  try {
    await decide(await caughtNow(), "queued", now);
    return fixView(await send(claimFix(await caughtNow(), brief, build), now), false);
  } catch (error) {
    const first = await underWay(await caughtNow());
    if (!first) throw error;
    return fixView(first, true);
  }
}

export async function crashFix(id: string): Promise<CrashFix> {
  const fix = await fixById(id);
  if (!fix) throw Boom.notFound("No such fix");
  return fixView(fix, true);
}
