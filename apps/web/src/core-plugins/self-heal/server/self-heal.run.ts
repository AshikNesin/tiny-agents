import { logger } from "@groot/core/logger";
import type { Notification } from "@groot/core/notification/notifier";
import type { WorkerReport } from "../../../shared/api/handoff-result";
import { startOfLocalDay } from "../../../shared/checkin";
import { fixIsActive, fixWaitsForOwner } from "../../../shared/machines/self-heal";
import type { ProblemFixRow, ProblemRow } from "../../../server/db";
import type { SideCaller } from "../../../server/api/bots/side-call";
import {
  selfHealBlocked,
  selfHealFixed,
  selfHealNeedsYou,
} from "../../../server/api/notifications/notifications.events";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import { isT3CodeDown, t3code } from "../../t3code/server/public";
import { followRun } from "../../t3code/server/public";
import { pastDeadline, verifyReport, type PullReader } from "../../t3code/server/public";
import { fixBrief } from "./self-heal.brief";
import type { Capture } from "./self-heal.capture";
import { OWN_COMPONENT } from "./self-heal.catch";
import { judge } from "./self-heal.judge";
import { noteBuild, readStatus, selfHealSettings, updateStatus } from "./self-heal.settings";
import {
  claimFix,
  corrections,
  fileVerdict,
  fixesOf,
  fixesSince,
  markTold,
  moveFix,
  moveProblem,
  nextToSend,
  noteFix,
  openFixes,
  prune,
  reportOf,
  reviewTemporary,
  titleOf,
  unjudged,
  untold,
  urgentSince,
  verifying,
  type OpenFix,
} from "./self-heal.store";
import { errorText } from "@tiny-agents/std";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const JUDGED_PER_RUN = 20;
const JUDGED_AT_ONCE = 4;
const URGENT_AFTER_MS = MINUTE_MS;
const REVIEW_AFTER_MS = 2 * HOUR_MS;
const MISSED_BEFORE_TELLING = 2;
const DOWN_BEFORE_TELLING_MS = HOUR_MS;
const PULL_RECHECK_MS = 10 * MINUTE_MS;
const DEPLOY_MS = 15 * MINUTE_MS;
const NEVER_LIVE_MS = 7 * DAY_MS;
const WATCH_MS = DAY_MS;
const OFTEN_PER_DAY = 3;

export interface HealDeps {
  sideCaller: SideCaller | undefined;
  github: PullReader;
  notify(notification: Notification): void;
  capture: Pick<Capture, "flush">;
  build: string | null;
}

const log = () => logger.child({ component: OWN_COMPONENT });

async function judgeProblems(deps: HealDeps, now: Date): Promise<void> {
  await reviewTemporary(now);
  const rows = await unjudged(JUDGED_PER_RUN);
  const status = await readStatus();
  if (rows.length === 0) return;
  const corrected = await corrections();
  let answered = 0;
  for (let at = 0; at < rows.length; at += JUDGED_AT_ONCE) {
    const batch = rows.slice(at, at + JUDGED_AT_ONCE);
    const verdicts = await Promise.all(batch.map((row) => judge(deps.sideCaller, row, corrected)));
    for (const [index, verdict] of verdicts.entries()) {
      if (!verdict) continue;
      answered += 1;
      const row = batch[index]!;
      await fileVerdict(row.id, verdict.state, {
        title: verdict.title ?? row.title,
        reason: verdict.reason,
        setting: verdict.setting,
        judgedAt: now,
        judgedCount: row.count,
        reviewAt: verdict.state === "watching" ? new Date(now.getTime() + REVIEW_AFTER_MS) : null,
      });
    }
    if (answered === 0) break;
  }
  const modelMissed = answered > 0 ? 0 : status.modelMissed + 1;
  await updateStatus({ modelMissed });
  if (modelMissed === MISSED_BEFORE_TELLING) {
    deps.notify(
      selfHealBlocked(
        "No model answered, so errors are waiting to be checked. Pick a self-heal model in Settings, Models.",
        now.getTime(),
      ),
    );
  }
}

async function noteT3(deps: HealDeps, now: Date, down: boolean): Promise<void> {
  const status = await readStatus();
  if (!down) {
    if (status.t3DownSince !== null) await updateStatus({ t3DownSince: null, t3DownTold: false });
    return;
  }
  const since = status.t3DownSince ?? now.getTime();
  const tell = !status.t3DownTold && now.getTime() - since >= DOWN_BEFORE_TELLING_MS;
  await updateStatus({ t3DownSince: since, t3DownTold: status.t3DownTold || tell });
  if (tell) {
    deps.notify(
      selfHealBlocked(
        "T3 Code can't be reached, so bugs are waiting to be sent. Check it in Settings → Use from other apps.",
        now.getTime(),
      ),
    );
  }
}

export async function deliver(fix: ProblemFixRow, repo: string, now: Date): Promise<void> {
  const sent = await t3code().start({
    requestId: fix.id,
    brief: fix.brief,
    repo,
    requester: "Self-heal",
  });
  await moveFix(fix.id, "running", {
    threadId: sent.threadId,
    threadLink: sent.link ?? null,
    runId: sent.runId,
    runStartedAt: now,
  });
}

async function sendNext(deps: HealDeps, now: Date): Promise<void> {
  const settings = selfHealSettings();
  if (!settings.sendFixes || (await openFixes()).some(({ fix }) => fixIsActive(fix.status))) return;
  const today = startOfLocalDay(now, ownerTimeZone());
  if ((await fixesSince(today)) >= settings.fixesPerDay) return;
  const problem = await nextToSend();
  if (!problem) return;
  try {
    await t3code().check();
    const { builds } = await readStatus();
    const earlier = await fixesOf([problem.id]);
    const brief = fixBrief({ problem, earlier, settings, builds, build: deps.build });
    await deliver(claimFix(problem, brief, deps.build), settings.repo, now);
    await noteT3(deps, now, false);
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    await noteT3(deps, now, true);
  }
}

const NO_ANSWER = "T3 Code gave no answer in 6 hours.";

async function fail({ fix, problem }: OpenFix, summary: string, now: Date): Promise<void> {
  if (!(await moveFix(fix.id, "failed", { summary, settledAt: now }))) return;
  await moveProblem(problem.id, "gave_up", { reason: summary });
}

async function finish({ fix, problem }: OpenFix, report: WorkerReport, now: Date): Promise<void> {
  const changed = report.pullRequests.length > 0;
  const moved = await moveFix(fix.id, "done", {
    summary: report.summary,
    question: null,
    report: JSON.stringify(report),
    settledAt: now,
    watchUntil: changed ? null : new Date(now.getTime() + WATCH_MS),
  });
  if (moved) await moveProblem(problem.id, "verifying", { reason: report.summary });
}

async function settle(
  deps: HealDeps,
  open: OpenFix,
  report: WorkerReport,
  now: Date,
): Promise<void> {
  const { fix } = open;
  const verdict = await verifyReport(report, deps.github, {
    pastDeadline: pastDeadline(fix.runStartedAt ?? now, now),
  });
  if (verdict.kind === "pending") {
    await noteFix(fix.id, { report: JSON.stringify(report), checkedAt: now });
    return;
  }
  if (verdict.status === "failed") return fail(open, report.summary, now);
  const known = verdict.verification?.state === "checked" ? verdict.verification.pulls : null;
  const merged = known
    ? known.every((pull) => pull.state === "merged")
    : report.pullRequests.every((pull) => pull.merged);
  if (verdict.status === "done" && merged) return finish(open, report, now);
  const held = { report: JSON.stringify(report), checkedAt: now, summary: report.summary };
  if (verdict.status === "needs_user") {
    const question = verdict.reason ?? report.question ?? report.summary;
    await moveFix(fix.id, "needs_user", { ...held, question });
    return;
  }
  await moveFix(fix.id, "waiting_merge", held);
}

async function checkPulls(deps: HealDeps, open: OpenFix, now: Date): Promise<void> {
  const { fix } = open;
  const report = reportOf(fix);
  if (!report?.pullRequests.length) return;
  if (now.getTime() - (fix.checkedAt?.getTime() ?? 0) < PULL_RECHECK_MS) return;
  await noteFix(fix.id, { checkedAt: now });
  const pulls = await Promise.all(report.pullRequests.map((pull) => deps.github.read(pull.url)));
  if (pulls.some((pull) => pull.state !== "merged" && pull.state !== "closed")) return;
  if (pulls.some((pull) => pull.state === "merged")) return finish(open, report, now);
  await fail(open, "The pull request was closed without merging.", now);
}

async function advance(deps: HealDeps, open: OpenFix, now: Date): Promise<void> {
  const { fix } = open;
  if (fixWaitsForOwner(fix.status)) {
    return checkPulls(deps, open, now);
  }
  const startedAt = fix.runStartedAt ?? fix.createdAt;
  if (fix.status === "sending") {
    if (pastDeadline(startedAt, now))
      return fail(open, "T3 Code could not be reached to send this.", now);
    return deliver(fix, selfHealSettings().repo, now);
  }
  const held = reportOf(fix);
  if (held && fix.checkedAt) return settle(deps, open, held, now);
  if (!fix.threadId || !fix.runId) return fail(open, "The request to T3 Code was lost.", now);
  const news = await followRun({ threadId: fix.threadId, runId: fix.runId, startedAt }, now).catch(
    async (error: unknown) => {
      if (isT3CodeDown(error) && pastDeadline(startedAt, now)) await fail(open, NO_ANSWER, now);
      throw error;
    },
  );
  if (news.state === "report") return settle(deps, open, news.report, now);
  if (news.state === "lost") return fail(open, news.note, now);
  if (news.state === "no_answer") return fail(open, NO_ANSWER, now);
}

async function advanceFixes(deps: HealDeps, now: Date): Promise<void> {
  for (const open of await openFixes()) {
    try {
      await advance(deps, open, now);
      if (fixIsActive(open.fix.status)) await noteT3(deps, now, false);
    } catch (error) {
      if (isT3CodeDown(error)) await noteT3(deps, now, true);
      log().warn({ error, fixId: open.fix.id }, "Self-heal could not follow a fix");
    }
  }
}

function isLive(fix: ProblemFixRow, build: string | null, now: Date): boolean {
  if (build === null || fix.sentBuild === null) return true;
  const waited = now.getTime() - (fix.settledAt ?? now).getTime();
  return build !== fix.sentBuild && waited >= DEPLOY_MS;
}

function perDay(row: ProblemRow): number {
  const days = (row.lastSeenAt.getTime() - row.firstSeenAt.getTime()) / DAY_MS;
  return row.count / Math.max(1, days);
}

async function watchFixes(deps: HealDeps, now: Date): Promise<void> {
  for (const { fix, problem } of await verifying()) {
    if (fix.watchUntil === null) {
      if (isLive(fix, deps.build, now)) {
        await noteFix(fix.id, { watchUntil: new Date(now.getTime() + WATCH_MS) });
      } else if (now.getTime() - (fix.settledAt ?? now).getTime() >= NEVER_LIVE_MS) {
        await moveProblem(problem.id, "unproven", {
          reason: "The fix is merged, but no new build has started since.",
        });
      }
      continue;
    }
    if (fix.watchUntil > now) continue;
    const often = perDay(problem) >= OFTEN_PER_DAY;
    await moveProblem(problem.id, often ? "resolved" : "unproven");
  }
}

async function tellOwner(deps: HealDeps): Promise<void> {
  const rows = await untold();
  const asks = rows.filter((row) => !["resolved", "unproven"].includes(row.state));
  if (asks.length > 0) deps.notify(selfHealNeedsYou(asks.map(needOf)));
  for (const row of rows) {
    if (row.state !== "resolved" && row.state !== "unproven") continue;
    deps.notify(selfHealFixed(row.id, titleOf(row), row.state === "resolved"));
  }
  await markTold(rows);
  for (const { fix, problem } of await openFixes()) {
    if (fixIsActive(fix.status) || fix.toldStatus === fix.status) continue;
    const text =
      fix.status === "needs_user"
        ? (fix.question ?? "It needs your answer.")
        : "The fix is ready for you to merge.";
    deps.notify(
      selfHealNeedsYou([{ id: fix.id, state: fix.status, title: titleOf(problem), text }]),
    );
    await noteFix(fix.id, { toldStatus: fix.status });
  }
}

const needOf = (row: ProblemRow) => ({
  id: row.id,
  state: row.state,
  title: titleOf(row),
  text: row.setting ?? row.reason ?? "Open it to decide.",
});

async function isDue(now: Date): Promise<boolean> {
  const { lastRunAt, modelMissed } = await readStatus();
  const interval = selfHealSettings().intervalMinutes * MINUTE_MS;
  if (lastRunAt === null || now.getTime() - lastRunAt >= interval) return true;
  return modelMissed === 0 && urgentSince(new Date(now.getTime() - URGENT_AFTER_MS));
}

export async function healOnce(
  deps: HealDeps,
  options: { now?: Date; force?: boolean } = {},
): Promise<void> {
  const now = options.now ?? new Date();
  await deps.capture.flush();
  await noteBuild(deps.build, now);
  await advanceFixes(deps, now);
  await watchFixes(deps, now);
  if (selfHealSettings().enabled) {
    if (options.force || (await isDue(now))) {
      await updateStatus({ lastRunAt: now.getTime() });
      await judgeProblems(deps, now);
      await prune(now);
    }
    await sendNext(deps, now);
  }
  await tellOwner(deps);
}

export interface SelfHealLoop {
  tick(force?: boolean): Promise<void>;
  stop(): void;
}

export function startSelfHeal(deps: HealDeps, everyMs = MINUTE_MS): SelfHealLoop {
  let running: Promise<void> | undefined;
  let failures = 0;

  async function guarded(force: boolean): Promise<void> {
    try {
      await healOnce(deps, { force });
      failures = 0;
    } catch (error) {
      failures += 1;
      log().error({ error }, "Self-heal failed");
      if (failures !== MISSED_BEFORE_TELLING) return;
      const reason = errorText(error);
      deps.notify(selfHealBlocked(`Self-heal itself is failing: ${reason}`, Date.now()));
    }
  }

  async function tick(force = false): Promise<void> {
    if (running) {
      if (!force) return running;
      await running;
      return tick(force);
    }
    running = guarded(force).finally(() => {
      running = undefined;
    });
    return running;
  }

  const timer = setInterval(() => void tick(), everyMs);
  timer.unref?.();
  return { tick, stop: () => clearInterval(timer) };
}
