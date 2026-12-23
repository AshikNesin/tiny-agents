import { waitFocus, workPath } from "../../../shared/app-links";
import type { Notification, NotificationActions } from "@groot/core/notification/notifier";
import { scrubText } from "@groot/core/notification/scrub";
import type { VaultAlertKind } from "../vault/vault.alerts";
import { eventPicker, type PlacedEvent } from "./notifications.slot";

export const NOTIFICATION_EVENTS = [
  {
    event: "approval.requested",
    label: "Approval needed",
    description: "A bot wants to run a tool that asks first.",
    category: "needs_input",
    defaultEnabled: true,
    order: 10,
  },
  {
    event: "question.asked",
    label: "Question asked",
    description: "A bot asked you clarifying questions and is waiting.",
    category: "needs_input",
    defaultEnabled: true,
    order: 20,
  },
  {
    event: "credential.requested",
    label: "Sign-in needed",
    description: "A bot asked you to fill in a login it does not have.",
    category: "needs_input",
    defaultEnabled: true,
    order: 30,
  },
  {
    event: "input.reminder",
    label: "Still waiting reminder",
    description: "One reminder when an approval or question is still unanswered.",
    category: "needs_input",
    defaultEnabled: true,
    order: 40,
  },
  {
    event: "bot.message",
    label: "Bot messages",
    description: "A bot messaged you while you were away, after work you didn't start yourself.",
    category: "notify",
    defaultEnabled: false,
    order: 50,
  },
  {
    event: "run.failed",
    label: "Reply failed",
    description: "A bot's reply ended in a model error while you were away.",
    category: "notify",
    defaultEnabled: true,
    order: 90,
  },
  {
    event: "run.long_done",
    label: "Long reply finished",
    description: "A long-running reply finished while you were away.",
    category: "notify",
    defaultEnabled: false,
    order: 100,
  },
  {
    event: "vault.alert",
    label: "Vault alerts",
    description: "A vault value was revealed or an item deleted, or a bot was refused a fill.",
    category: "security",
    defaultEnabled: true,
    locked: true,
    order: 170,
  },
] as const satisfies readonly PlacedEvent[];

const eventOf = eventPicker(NOTIFICATION_EVENTS);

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
    ...eventOf("approval.requested"),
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
    ...eventOf("approval.requested"),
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
    ...eventOf("credential.requested"),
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
    ...eventOf("question.asked"),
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
    ...eventOf("input.reminder"),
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

export function runFailed(bot: BotRef, replyAt: number, error?: string): Notification {
  return {
    ...eventOf("run.failed"),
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
    ...eventOf("run.long_done"),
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
    ...eventOf("bot.message"),
    title: `💬 ${bot.name}`,
    message: scrubText(sent.join("\n\n")) ?? `${bot.name} sent you a message.`,
    path: pathOf(bot),
    urlTitle: "Open chat",
    priority: 0,
    dedupeKey: `bot-message:${bot.conversationId}:${replyAt}`,
    botId: bot.id,
  };
}

export function vaultAlert(kind: VaultAlertKind, title: string, message: string): Notification {
  return {
    ...eventOf("vault.alert"),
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
