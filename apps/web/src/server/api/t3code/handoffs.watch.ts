import { eq } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import type { Notification } from "@groot/core/notification/notifier";
import { sanitizePeerText } from "@tiny-agents/agent";
import type { OrchestratorOutput } from "@tiny-agents/t3code";
import type {
  HandoffVerification,
  PullFacts,
  WorkerReport,
} from "../../../shared/api/handoff-result";
import { botMessages, db, type HandoffRow, type HandoffRunRow } from "../../db";
import { submitToBot } from "../bots/bots.conversation";
import { createDeliveries, relayText, type DeliveryRuntime } from "../bots/bots.delivery";
import { conversationOwner } from "../bots/bots.owner";
import { codeUpdate } from "../notifications/notifications.events";
import { announcePluginChange } from "../bots/bots.events";
import { resend, taskIdOfConversation } from "./handoffs.service";
import {
  holdReport,
  markReplyDelivered,
  openRuns,
  owedReplies,
  reportOf,
  settleRun,
  settleStop,
  unsentSince,
  verificationOf,
  type OpenRun,
  type OwedReply,
  type Settlement,
} from "./handoffs.store";
import {
  RUN_DEADLINE_MS,
  RUN_DEADLINE_TEXT,
  verifyReport,
  type PullReader,
  type Verdict,
} from "./handoffs.verify";
import { isT3CodeDown, t3code } from "./t3code.client";
import { keepSignedIn } from "./t3code.status";
import type { SandboxWorker } from "./handoffs.sandbox";

const POLL_MS = 2_000;
const DOWN_POLL_MS = 15_000;
const SIGN_IN_CHECK_MS = 60_000;
const RECHECK_MS = 30_000;
const SUMMARY_MAX = 4_000;
const FROM = "T3 Code";
const NO_ANSWER = `No answer from ${FROM} in ${RUN_DEADLINE_TEXT}.`;

type FinalVerdict = Extract<Verdict, { kind: "final" }>;

interface Voice {
  from: string;
  ranIn: string | null;
  words: string;
  checks: string;
  rest: string;
}

function voiceOf(handoff: Pick<HandoffRow, "worker" | "workerNote">): Voice {
  if (handoff.worker === "sandbox") {
    return {
      from: "the sandbox",
      ranIn: `Ran in the sandbox${handoff.workerNote ? `: ${handoff.workerNote}` : ""}.`,
      words: "The sandbox run's own words",
      checks: "Checks tiny-agents ran itself",
      rest: "the rest is in the pull request",
    };
  }
  return {
    from: FROM,
    ranIn: null,
    words: `${FROM}'s own words`,
    checks: `Checks ${FROM} says it ran`,
    rest: "the rest is in T3 Code",
  };
}

function clipped(text: string, rest = "the rest is in T3 Code"): string {
  const clean = sanitizePeerText(text);
  return clean.length > SUMMARY_MAX ? `${clean.slice(0, SUMMARY_MAX).trimEnd()}… (${rest})` : clean;
}

function reportOfOutput(output: OrchestratorOutput): WorkerReport {
  return {
    status: output.status,
    summary: output.summary,
    ...(output.question?.trim() ? { question: output.question.trim() } : {}),
    threads: output.threads,
    pullRequests: output.pullRequests,
    checks: output.checks ?? [],
  };
}

const CI_TEXT: Record<PullFacts["ci"], string> = {
  green: "CI green",
  red: "CI red",
  pending: "CI pending",
  none: "no CI checks",
};

function factLine(fact: PullFacts): string {
  const parts = [fact.state, CI_TEXT[fact.ci], `head ${fact.headSha.slice(0, 7)}`];
  if (fact.autoMerge && fact.state !== "merged") parts.push("auto-merge on");
  return `- ${fact.url}: ${parts.join(", ")}`;
}

function githubBlock(report: WorkerReport, verification: HandoffVerification | null): string[] {
  if (!verification) return [];
  if (verification.state === "unchecked") {
    return [
      [
        `CI not checked: ${verification.reason}`,
        ...report.pullRequests.map((pull) => `- Pull request: ${pull.url}`),
      ].join("\n"),
    ];
  }
  return [["Checked on GitHub:", ...verification.pulls.map(factLine)].join("\n")];
}

function reportReply(
  handoff: Pick<HandoffRow, "id" | "title" | "worker" | "workerNote">,
  report: WorkerReport,
  verdict: FinalVerdict,
): string {
  const voice = voiceOf(handoff);
  const from = voice.from[0]!.toUpperCase() + voice.from.slice(1);
  const name = `**${handoff.title}** (${handoff.id})`;
  const head = verdict.reason
    ? `${from} says it finished ${name}, but GitHub disagrees: ${verdict.reason}. Tell the owner; code_send can ask ${voice.from} to fix it.`
    : {
        done: `${from} finished ${name}.`,
        failed: `${from} could not finish ${name}.`,
        needs_user: `${from} needs the owner's answer on ${name}: ${clipped(report.question || report.summary, voice.rest)} Ask the owner, then pass their answer on with code_send.`,
      }[report.status];
  const words = report.summary.trim()
    ? [`${voice.words}: ${clipped(report.summary, voice.rest)}`]
    : [];
  const checks = report.checks.length
    ? [
        [
          `${voice.checks}:`,
          ...report.checks.map(
            (check) =>
              `- ${sanitizePeerText(check.command)}: ${check.passed ? "passed" : "failed"}`,
          ),
        ].join("\n"),
      ]
    : [];
  const threads = report.threads.map((thread) => `- Thread: ${thread.link}`);
  return relayText(
    voice.from,
    [
      head,
      ...(voice.ranIn ? [voice.ranIn] : []),
      ...githubBlock(report, verdict.verification),
      ...words,
      ...checks,
      ...(threads.length ? [threads.join("\n")] : []),
    ].join("\n\n"),
  );
}

function noteReply(handoff: Pick<HandoffRow, "id" | "title">, note: string): string {
  return relayText(
    FROM,
    `${FROM} gave no result for **${handoff.title}** (${handoff.id}): ${note} Tell the owner; code_send can ask it again.`,
  );
}

export async function deliverHandoffReply(rt: DeliveryRuntime, owed: OwedReply): Promise<void> {
  const { handoff } = owed;
  const requestId = `code-${owed.runId}`;
  const peer = { kind: "reply" as const, name: voiceOf(handoff).from };
  const submission = { requestId, text: owed.reply, peer };
  const conversationId = handoff.conversationId;
  const owner = conversationId ? await conversationOwner(conversationId) : undefined;
  const own = owner?.bot.id === handoff.botId ? owner : undefined;
  if (conversationId && own?.kind === "routine") {
    await submitToBot(handoff.botId, submission, rt, { unattendedConversationId: conversationId });
    return;
  }
  if (conversationId && own?.kind === "task") {
    await submitToBot(handoff.botId, submission, rt, { ownConversationId: conversationId });
    return;
  }
  if (conversationId && own?.kind === "delivery") {
    const asked = await db.query.botMessages.findFirst({
      where: eq(botMessages.id, own.deliveryId),
      columns: { replyToBotId: true },
    });
    await createDeliveries(rt).deliver({
      requestId,
      kind: "send",
      toBotId: handoff.botId,
      fromBotId: null,
      replyToBotId: asked?.replyToBotId ?? null,
      conversationId,
      text: owed.reply,
      prompt: owed.reply,
      peer,
    });
    return;
  }
  await submitToBot(handoff.botId, submission, rt);
}

export interface WatchDeps {
  deliver(owed: OwedReply): Promise<void>;
  notify(notification: Notification): void;
  github: PullReader;
  sandbox?: SandboxWorker;
  pollMs?: number;
  recheckMs?: number;
}

export interface HandoffWatch {
  tick(): Promise<void>;
  stop(): void;
}

async function pathOf(handoff: HandoffRow): Promise<string> {
  const taskId = handoff.conversationId
    ? await taskIdOfConversation(handoff.conversationId)
    : undefined;
  return taskId
    ? `/tasks/${encodeURIComponent(taskId)}`
    : `/chats/${encodeURIComponent(handoff.botId)}`;
}

const pastDeadline = (run: HandoffRunRow) =>
  Date.now() - run.createdAt.getTime() >= RUN_DEADLINE_MS;

export function startHandoffWatch(deps: WatchDeps): HandoffWatch {
  let stopped = false;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let down = false;
  let signInCheckedAt = 0;
  const sending = new Set<string>();
  const recheckMs = deps.recheckMs ?? RECHECK_MS;

  async function settle(runId: string, settlement: Settlement) {
    const after = settleRun(runId, settlement);
    if (!after) return;
    announcePluginChange({ type: "tasks.changed" });
    if (after.status === "needs_user" && after.dismissedAt !== null) return;
    if (after.status === "done" || after.status === "failed" || after.status === "needs_user") {
      deps.notify(
        codeUpdate(
          { id: after.id, title: after.title, path: await pathOf(after) },
          after.status,
          after.status === "needs_user"
            ? (after.question ?? undefined)
            : (after.summary ?? undefined),
          runId,
        ),
      );
    }
  }

  async function check(run: HandoffRunRow, handoff: HandoffRow, report: WorkerReport) {
    const late = pastDeadline(run);
    const before = verificationOf(handoff);
    const held = run.report !== null && before?.state === "checking";
    if (held && !late && Date.now() - before.checkedAt < recheckMs) return;
    const verdict = await verifyReport(report, deps.github, { pastDeadline: late });
    if (verdict.kind === "pending") {
      holdReport(run.id, report, verdict.verification);
      announcePluginChange({ type: "tasks.changed" });
      return;
    }
    await settle(run.id, {
      status: verdict.status,
      summary: report.summary,
      question: verdict.reason ?? report.question ?? null,
      report,
      verification: verdict.verification,
      reply: reportReply(handoff, report, verdict),
    });
  }

  async function advance({ run, handoff }: OpenRun) {
    if (run.kind === "cancel") {
      if (pastDeadline(run) || (await t3code().ended(run.threadId, run.runId))) {
        if (settleStop(run.id)) announcePluginChange({ type: "tasks.changed" });
      }
      return;
    }
    const held = reportOf(run);
    if (held) return check(run, handoff, held);
    if (run.worker === "sandbox") return deps.sandbox?.advance(handoff.id);
    const late = pastDeadline(run);
    const reading = await t3code()
      .read(run.threadId, run.runId)
      .catch((error: unknown) => {
        if (late) return { state: "waiting" } as const;
        throw error;
      });
    if (reading.state === "output") return check(run, handoff, reportOfOutput(reading.output));
    if (reading.state === "lost") {
      return settle(run.id, {
        status: "failed",
        summary: reading.note,
        question: null,
        report: null,
        verification: null,
        reply: noteReply(handoff, reading.note),
      });
    }
    if (!late) return;
    await settle(run.id, {
      status: "needs_user",
      summary: NO_ANSWER,
      question: NO_ANSWER,
      report: null,
      verification: null,
      reply: noteReply(handoff, NO_ANSWER),
    });
  }

  async function poll() {
    const runs = await openRuns();
    const results = await Promise.allSettled(runs.map((open) => advance(open)));
    down = false;
    results.forEach((result, index) => {
      if (result.status === "fulfilled") return;
      if (isT3CodeDown(result.reason)) down = true;
      logger.warn(
        { error: result.reason, handoffId: runs[index]!.handoff.id },
        "T3 Code: reading a hand-off failed",
      );
    });
  }

  async function retryUnsent() {
    const rows = await unsentSince(new Date(Date.now() - RUN_DEADLINE_MS));
    if (rows.length === 0 || stopped) return;
    try {
      await t3code().check();
    } catch (error) {
      down = true;
      logger.warn({ error }, "T3 Code: still down, so unsent hand-offs wait");
      return;
    }
    for (const row of rows) {
      if (stopped) return;
      const sent = await resend(row);
      if ("error" in sent) {
        down = true;
        return;
      }
      announcePluginChange({ type: "tasks.changed" });
    }
  }

  async function sweep() {
    for (const owed of await owedReplies()) {
      if (stopped || sending.has(owed.runId)) continue;
      sending.add(owed.runId);
      try {
        await deps.deliver(owed);
        await markReplyDelivered(owed.runId);
      } catch (error) {
        logger.warn(
          { error, handoffId: owed.handoff.id },
          "T3 Code: delivering a hand-off's reply failed (will retry)",
        );
      } finally {
        sending.delete(owed.runId);
      }
    }
  }

  async function once() {
    if (Date.now() - signInCheckedAt >= SIGN_IN_CHECK_MS) {
      signInCheckedAt = Date.now();
      await keepSignedIn().catch((error: unknown) =>
        logger.warn({ error }, "T3 Code: checking the sign-in failed"),
      );
    }
    await poll();
    await retryUnsent();
    await sweep();
    await deps.sandbox?.sweep();
  }

  function tick(): Promise<void> {
    running ??= once()
      .catch((error: unknown) => logger.warn({ error }, "T3 Code: the hand-off watch failed"))
      .finally(() => {
        running = undefined;
      });
    return running;
  }

  function schedule() {
    if (stopped) return;
    timer = setTimeout(
      () => {
        void tick().then(schedule);
      },
      deps.pollMs ?? (down ? DOWN_POLL_MS : POLL_MS),
    );
    timer.unref?.();
  }
  void tick().then(schedule);

  return {
    tick,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
