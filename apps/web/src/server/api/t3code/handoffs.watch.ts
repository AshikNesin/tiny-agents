import { eq } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import type { Notification } from "@groot/core/notification/notifier";
import { sanitizePeerText } from "@tiny-agents/agent";
import type { OrchestratorOutput, RunReading } from "@tiny-agents/t3code";
import { botMessages, db, type HandoffRow } from "../../db";
import { submitToBot } from "../bots/bots.conversation";
import { createDeliveries, relayText, type DeliveryRuntime } from "../bots/bots.delivery";
import { conversationOwner } from "../bots/bots.owner";
import { codeUpdate } from "../notifications/notifications.events";
import { announcePluginChange } from "../bots/bots.events";
import { taskIdOfConversation } from "./handoffs.service";
import {
  markReplyDelivered,
  openRuns,
  owedReplies,
  settleRun,
  type OwedReply,
  type Settlement,
} from "./handoffs.store";
import { t3code } from "./t3code.client";
import { keepSignedIn } from "./t3code.status";

const POLL_MS = 2_000;
const DOWN_POLL_MS = 15_000;
const SIGN_IN_CHECK_MS = 60_000;
const SUMMARY_MAX = 4_000;
const FROM = "T3 Code";

function clipped(text: string): string {
  const clean = sanitizePeerText(text);
  return clean.length > SUMMARY_MAX
    ? `${clean.slice(0, SUMMARY_MAX).trimEnd()}… (the rest is in T3 Code)`
    : clean;
}

function links(output: OrchestratorOutput): string[] {
  return [
    ...output.threads.map((thread) => `- Thread: ${thread.link}`),
    ...output.pullRequests.map((pull) => `- Pull request (${pull.state}): ${pull.url}`),
  ];
}

function replyText(handoff: Pick<HandoffRow, "id" | "title">, reading: RunReading): string {
  const name = `**${handoff.title}** (${handoff.id})`;
  if (reading.state === "waiting") throw new Error("A waiting run has no reply");
  if (reading.state === "lost") {
    return relayText(
      FROM,
      `${FROM} lost track of ${name}: ${reading.note} Tell the owner; code_send can ask it again.`,
    );
  }
  const { output } = reading;
  const head = {
    done: `${FROM} finished ${name}.`,
    failed: `${FROM} could not finish ${name}.`,
    needs_user: `${FROM} needs the owner's answer on ${name}: ${clipped(output.question?.trim() || output.summary)} Ask the owner, then pass their answer on with code_send.`,
  }[output.status];
  const body = output.summary.trim() ? [clipped(output.summary)] : [];
  const tail = links(output);
  return relayText(FROM, [head, ...body, ...(tail.length ? [tail.join("\n")] : [])].join("\n\n"));
}

export async function deliverHandoffReply(rt: DeliveryRuntime, owed: OwedReply): Promise<void> {
  const { handoff } = owed;
  const requestId = `code-${owed.runId}`;
  const peer = { kind: "reply" as const, name: FROM };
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
  pollMs?: number;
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

export function startHandoffWatch(deps: WatchDeps): HandoffWatch {
  let stopped = false;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let down = false;
  let signInCheckedAt = 0;
  const sending = new Set<string>();

  async function settle(runId: string, handoff: HandoffRow, reading: RunReading) {
    if (reading.state === "waiting") return;
    const reply = replyText(handoff, reading);
    const settlement: Settlement =
      reading.state === "output"
        ? { kind: "output", output: reading.output, reply }
        : { kind: "lost", note: reading.note, reply };
    const after = settleRun(runId, settlement);
    if (!after) return;
    announcePluginChange({ type: "tasks.changed" });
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

  async function poll() {
    down = false;
    for (const { run, handoff } of await openRuns()) {
      if (stopped) return;
      try {
        await settle(run.id, handoff, await t3code().read(run.threadId, run.runId));
      } catch (error) {
        down = true;
        logger.warn({ error, handoffId: handoff.id }, "T3 Code: reading a hand-off failed");
      }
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
    await sweep();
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
