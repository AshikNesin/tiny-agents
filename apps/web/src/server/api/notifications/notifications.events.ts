import { chatPath, taskPath, waitFocus, workPath } from "../../../shared/app-links";
import { SCHEDULED_PATH } from "../../../shared/routines-schedule";
import type {
  Notification,
  NotificationActions,
  NotificationEventDef,
} from "@groot/core/notification/notifier";
import { scrubText } from "@groot/core/notification/scrub";

export const NOTIFICATION_EVENTS: NotificationEventDef[] = [
  {
    event: "approval.requested",
    label: "Approval needed",
    description: "A bot wants to run a tool that asks first.",
    category: "needs_input",
    defaultEnabled: true,
  },
  {
    event: "question.asked",
    label: "Question asked",
    description: "A bot asked you clarifying questions and is waiting.",
    category: "needs_input",
    defaultEnabled: true,
  },
  {
    event: "credential.requested",
    label: "Sign-in needed",
    description: "A bot asked you to fill in a login it does not have.",
    category: "needs_input",
    defaultEnabled: true,
  },
  {
    event: "input.reminder",
    label: "Still waiting reminder",
    description: "One reminder when an approval or question is still unanswered.",
    category: "needs_input",
    defaultEnabled: true,
  },
  {
    event: "bot.message",
    label: "Bot messages",
    description: "A bot messaged you while you were away, after work you didn't start yourself.",
    category: "notify",
    defaultEnabled: false,
  },
  {
    event: "routine.succeeded",
    label: "Schedule messages",
    description: "A quiet push with what a schedule sent you. Runs with nothing new send none.",
    category: "notify",
    defaultEnabled: false,
  },
  {
    event: "brief.morning",
    label: "Morning brief",
    description:
      "One quiet push each morning with what needs you, what finished and what is suggested.",
    category: "notify",
    defaultEnabled: true,
  },
  {
    event: "routine.failed",
    label: "Schedule went wrong",
    description: "A schedule started going wrong, needs you, or was paused.",
    category: "notify",
    defaultEnabled: true,
  },
  {
    event: "run.failed",
    label: "Reply failed",
    description: "A bot's reply ended in a model error while you were away.",
    category: "notify",
    defaultEnabled: true,
  },
  {
    event: "run.long_done",
    label: "Long reply finished",
    description: "A long-running reply finished while you were away.",
    category: "notify",
    defaultEnabled: false,
  },
  {
    event: "task.failed",
    label: "Task went wrong",
    description: "A task a bot was working on hit a problem while its page was closed.",
    category: "notify",
    defaultEnabled: true,
  },
  {
    event: "task.ready",
    label: "Task ready for review",
    description: "A bot finished a task and it waits for your review, while its page was closed.",
    category: "notify",
    defaultEnabled: false,
  },
  {
    event: "code.update",
    label: "Code updates",
    description: "Coding work handed to T3 Code finished or failed.",
    category: "notify",
    defaultEnabled: false,
  },
  {
    event: "code.needs_you",
    label: "T3 Code needs you",
    description: "Coding work is waiting for your answer, or T3 Code needs a new sign-in.",
    category: "needs_input",
    defaultEnabled: true,
  },
  {
    event: "self_heal.needs_you",
    label: "Self-heal needs you",
    description: "An error needs a setting changed, your decision, or your answer on its fix.",
    category: "needs_input",
    defaultEnabled: true,
  },
  {
    event: "self_heal.fixed",
    label: "Self-heal fixed something",
    description: "A fix is live and the error stayed away for a day.",
    category: "notify",
    defaultEnabled: true,
  },
  {
    event: "vault.alert",
    label: "Vault alerts",
    description: "A vault value was revealed or an item deleted, or a bot was refused a fill.",
    category: "security",
    defaultEnabled: true,
    locked: true,
  },
];

export interface BotRef {
  id: string;
  name: string;
  conversationId: number;
  taskId?: string;
}

const pathOf = (bot: BotRef, focus?: string) =>
  workPath({ taskId: bot.taskId, botId: bot.id }, focus);

export const waitKey = (kind: "approval" | "question", conversation: number, task: number) =>
  `${kind}:${conversation}:${task}`;

function needsYou(bot: BotRef): Notification["coalesce"] {
  return {
    key: `needs:${bot.conversationId}`,
    summarize: (batch) => {
      const approvals = batch.filter((n) => n.event === "approval.requested").length;
      const questions = batch.length - approvals;
      const parts = [
        approvals > 0 ? `${approvals} approval${approvals === 1 ? "" : "s"}` : undefined,
        questions > 0 ? `${questions} question${questions === 1 ? "" : "s"}` : undefined,
      ].filter(Boolean);
      return {
        title: `✋ ${bot.name} needs you`,
        message: `${parts.join(" and ")} waiting. Open the chat to answer.`,
      };
    },
  };
}

const ttlUntil = (expiresAt: number | undefined) =>
  expiresAt === undefined
    ? {}
    : { ttlSeconds: Math.max(1, Math.round((expiresAt - Date.now()) / 1000)) };

export function approvalActions(
  bot: BotRef,
  task: number,
  tool: string,
  vault?: { grantable: boolean },
): NotificationActions {
  return vault
    ? { kind: "vault", botId: bot.id, taskId: task, tool, grantable: vault.grantable }
    : { kind: "tool", botId: bot.id, taskId: task, tool };
}

export function approvalRequested(
  bot: BotRef,
  task: number,
  tool: string,
  options: { subject?: string; expiresAt?: number; actions?: NotificationActions } = {},
): Notification {
  const subject = scrubText(options.subject, 120);
  return {
    event: "approval.requested",
    category: "needs_input",
    title: `✋ ${bot.name} needs approval`,
    message: subject
      ? `Wants to use ${subject} (${tool}). Open the chat to approve or deny.`
      : `Wants to run ${tool}. Open the chat to approve or deny.`,
    ...ttlUntil(options.expiresAt),
    path: pathOf(bot, waitFocus("approval", task)),
    urlTitle: "Open approval",
    priority: 1,
    dedupeKey: waitKey("approval", bot.conversationId, task),
    botId: bot.id,
    coalesce: needsYou(bot),
    ...(options.actions ? { actions: options.actions } : {}),
  };
}

export function takeoverRequested(bot: BotRef, task: number, reason?: string): Notification {
  return {
    event: "approval.requested",
    category: "needs_input",
    title: `✋ ${bot.name} needs you on the computer`,
    message: `${scrubText(reason, 160) ?? "Take over the computer"}. Open the chat to take control.`,
    path: pathOf(bot, waitFocus("takeover", task)),
    urlTitle: "Open chat",
    priority: 1,
    dedupeKey: waitKey("approval", bot.conversationId, task),
    botId: bot.id,
    coalesce: needsYou(bot),
  };
}

export function credentialRequested(
  bot: BotRef,
  task: number,
  subject: string | undefined,
  expiresAt: number | undefined,
): Notification {
  return {
    event: "credential.requested",
    category: "needs_input",
    title: `🔑 ${bot.name}: sign-in needed`,
    message: `${scrubText(subject, 160) ?? "A site needs your login"}. Open the request to fill it in.`,
    path: `/vault/requests/${task}`,
    urlTitle: "Open request",
    priority: 1,
    ...ttlUntil(expiresAt),
    dedupeKey: waitKey("approval", bot.conversationId, task),
    botId: bot.id,
  };
}

export function questionAsked(bot: BotRef, task: number, preview?: string): Notification {
  return {
    event: "question.asked",
    category: "needs_input",
    title: `❓ ${bot.name} has a question`,
    message: scrubText(preview) ?? "Open the chat to answer.",
    path: pathOf(bot, waitFocus("question", task)),
    urlTitle: "Answer",
    priority: 1,
    dedupeKey: waitKey("question", bot.conversationId, task),
    botId: bot.id,
    coalesce: needsYou(bot),
  };
}

export function inputReminder(
  bot: BotRef,
  kind: "approval" | "question",
  task: number,
  minutes: number,
  actions?: NotificationActions,
): Notification {
  return {
    event: "input.reminder",
    category: "needs_input",
    title: `⏰ ${bot.name} is still waiting`,
    message: `${kind === "approval" ? "An approval" : "A question"} has been waiting for ${minutes} min.`,
    path: pathOf(bot, waitFocus(kind, task)),
    urlTitle: kind === "approval" ? "Open approval" : "Answer",
    priority: 1,
    dedupeKey: `reminder:${waitKey(kind, bot.conversationId, task)}`,
    tag: waitKey(kind, bot.conversationId, task),
    botId: bot.id,
    ...(actions ? { actions } : {}),
  };
}

export interface RoutineRunRef {
  runId: string;
  routineName: string;
  bot: { id: string; name: string };
}

export function routineMessage(run: RoutineRunRef, text?: string | null): Notification {
  const preview = scrubText(text);
  return {
    event: "routine.succeeded",
    category: "notify",
    title: run.routineName,
    message: preview ? `${run.bot.name}: ${preview}` : `${run.bot.name} sent you a message.`,
    path: chatPath(run.bot.id),
    urlTitle: "Open chat",
    priority: -1,
    ttlSeconds: 24 * 60 * 60,
    dedupeKey: `routine:${run.runId}:delivered`,
    botId: run.bot.id,
  };
}

export function morningBrief(text: string, day: string): Notification {
  return {
    event: "brief.morning",
    category: "notify",
    title: "Morning brief",
    message: text,
    path: "/tasks",
    urlTitle: "Open Home",
    priority: -1,
    ttlSeconds: 12 * 60 * 60,
    dedupeKey: `brief:${day}`,
  };
}

export interface TaskUpdateRef {
  id: string;
  title: string;
  botId: string;
  botName: string;
}

export function taskUpdate(
  task: TaskUpdateRef,
  outcome: { kind: "ready" | "trouble"; text: string; key: string },
): Notification {
  const ready = outcome.kind === "ready";
  return {
    event: ready ? "task.ready" : "task.failed",
    category: "notify",
    title: ready ? `✅ ${task.botName}: ${task.title}` : `⚠️ ${task.botName}: ${task.title}`,
    message: scrubText(outcome.text) ?? (ready ? "Ready for review." : "It went wrong."),
    path: taskPath(task.id),
    urlTitle: "Open task",
    priority: ready ? -1 : 0,
    dedupeKey: `task:${task.id}:${outcome.kind}:${outcome.key}`,
    botId: task.botId,
  };
}

export type RoutineTrouble = "failed" | "needs_you" | "paused";

export function routineTrouble(
  run: RoutineRunRef,
  trouble: RoutineTrouble,
  reason?: string | null,
): Notification {
  const title =
    trouble === "paused"
      ? `⏸️ ${run.routineName} paused`
      : trouble === "needs_you"
        ? `✋ ${run.routineName} needs you`
        : `❌ ${run.routineName} failed`;
  const fallback =
    trouble === "paused"
      ? "It went wrong several runs in a row. Fix what it needs, then resume it."
      : trouble === "needs_you"
        ? "It could not go on without you."
        : "The schedule's run failed.";
  return {
    event: "routine.failed",
    category: "notify",
    title,
    message: scrubText(reason) ?? fallback,
    path: SCHEDULED_PATH,
    urlTitle: "Open schedules",
    priority: 0,
    dedupeKey: `routine:${run.runId}:${trouble}`,
    botId: run.bot.id,
  };
}

export function runFailed(bot: BotRef, replyAt: number, error?: string): Notification {
  return {
    event: "run.failed",
    category: "notify",
    title: `⚠️ ${bot.name}: reply failed`,
    message: scrubText(error) ?? "The model returned an error.",
    path: pathOf(bot),
    urlTitle: "Open chat",
    priority: 0,
    dedupeKey: `run-failed:${bot.conversationId}:${replyAt}`,
    botId: bot.id,
  };
}

export function runLongDone(
  bot: BotRef,
  replyAt: number,
  minutes: number,
  text?: string,
): Notification {
  return {
    event: "run.long_done",
    category: "notify",
    title: `✅ ${bot.name} finished`,
    message: scrubText(text) ?? `Done after ${minutes} min.`,
    path: pathOf(bot),
    urlTitle: "Open chat",
    priority: -1,
    dedupeKey: `long-done:${bot.conversationId}:${replyAt}`,
    botId: bot.id,
  };
}

export function botMessage(bot: BotRef, replyAt: number, sent: readonly string[]): Notification {
  return {
    event: "bot.message",
    category: "notify",
    title: `💬 ${bot.name}`,
    message: scrubText(sent.join("\n\n")) ?? `${bot.name} sent you a message.`,
    path: pathOf(bot),
    urlTitle: "Open chat",
    priority: 0,
    dedupeKey: `bot-message:${bot.conversationId}:${replyAt}`,
    botId: bot.id,
  };
}

export type CodeUpdateKind = "done" | "failed" | "needs_user";

export function codeUpdate(
  handoff: { id: string; title: string; path: string; from: string },
  kind: CodeUpdateKind,
  text: string | undefined,
  at: number | string,
): Notification {
  const from = handoff.from.charAt(0).toUpperCase() + handoff.from.slice(1);
  const title = {
    done: `✅ ${from} finished ${handoff.title}`,
    failed: `⚠️ ${from} could not finish ${handoff.title}`,
    needs_user: `✋ ${from} needs you on ${handoff.title}`,
  }[kind];
  return {
    event: kind === "needs_user" ? "code.needs_you" : "code.update",
    category: kind === "needs_user" ? "needs_input" : "notify",
    title,
    message: scrubText(text) ?? "Open it to see more.",
    path: handoff.path,
    urlTitle: "Open",
    priority: kind === "needs_user" ? 0 : -1,
    dedupeKey: `code:${handoff.id}:${kind}:${at}`,
  };
}

export function t3codeSignIn(detail: string, at: number): Notification {
  return {
    event: "code.needs_you",
    category: "needs_input",
    title: "✋ Sign in to T3 Code again",
    message: detail,
    path: "/settings/t3code",
    urlTitle: "Open Settings",
    priority: 0,
    dedupeKey: `t3code:sign-in:${at}`,
  };
}

const SELF_HEAL_PATH = "/settings/self-heal";

export interface SelfHealNeed {
  id: string;
  state: string;
  title: string;
  text: string;
}

export function selfHealNeedsYou(needs: readonly SelfHealNeed[]): Notification {
  const [first] = needs;
  const one = needs.length === 1 && first;
  return {
    event: "self_heal.needs_you",
    category: "needs_input",
    title: one ? `🩹 ${scrubText(first.title, 80)}` : `🩹 ${needs.length} errors need you`,
    message: one
      ? (scrubText(first.text) ?? "Open it to decide.")
      : needs.map((need) => `• ${scrubText(need.title, 80)}`).join("\n"),
    path: SELF_HEAL_PATH,
    urlTitle: "Open self-heal",
    priority: 0,
    dedupeKey: `self-heal:${needs.map((need) => `${need.id}:${need.state}`).join(",")}`,
  };
}

export function selfHealFixed(id: string, title: string, proven: boolean): Notification {
  return {
    event: "self_heal.fixed",
    category: "notify",
    title: `✅ Fixed: ${scrubText(title, 80)}`,
    message: proven
      ? "It has not come back in a day. Open it to see the chats it broke."
      : "It has not come back in a day, but it was rare, so that is not proof.",
    path: SELF_HEAL_PATH,
    urlTitle: "Open self-heal",
    priority: -1,
    dedupeKey: `self-heal:${id}:fixed`,
  };
}

export function selfHealBlocked(message: string, at: number): Notification {
  return {
    event: "self_heal.needs_you",
    category: "needs_input",
    title: "🩹 Self-heal is stuck",
    message: scrubText(message) ?? message,
    path: SELF_HEAL_PATH,
    urlTitle: "Open self-heal",
    priority: 0,
    dedupeKey: `self-heal:blocked:${at}`,
  };
}

export type VaultAlertKind = "revealed" | "deleted" | "refused";

export function vaultAlert(kind: VaultAlertKind, title: string, message: string): Notification {
  return {
    event: "vault.alert",
    category: "security",
    title: `🛡️ ${title}`,
    message,
    path: "/vault",
    urlTitle: "Open vault",
    priority: 1,
    dedupeKey: `vault:${kind}:${Date.now()}:${Math.random()}`,
  };
}

export function systemStarted(environment: string): Notification {
  return {
    event: "system.started",
    category: "system",
    title: "🚀 tiny-agents started",
    message: `Environment: ${environment}`,
    path: "/",
    priority: -2,
    dedupeKey: `started:${Date.now()}`,
  };
}
