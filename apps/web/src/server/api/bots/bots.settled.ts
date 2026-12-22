import { logger } from "@groot/core/logger";
import {
  finishedReplyOf,
  STOPPED_BEFORE_REPLY,
  type AgentHooks,
  type AgentRuntime,
  type ChatState,
} from "@tiny-agents/agent";
import type { ListenerEvent, Listeners } from "@tiny-agents/plugin";
import { conversationOwner, type ConversationOwner } from "./bots.owner";
import { createDeliveries } from "./bots.delivery";
import { botListStep } from "./bots.list";
import { turnBudgetOf } from "./bots.messaging";
import type { PluginListeners } from "../../plugins";
import { runNotificationsStep, type Notifier } from "../notifications/notifications.wiring";

export type ChatRead = () => Promise<ChatState>;

interface SettledConversation {
  conversationId: number;
  chat: ChatRead;
  owner: () => Promise<ConversationOwner | undefined>;
  startedAt?: number;
}

export interface SettledStep {
  name: string;
  run(settled: SettledConversation): Promise<unknown>;
  sweep?(): Promise<unknown>;
}

export async function settle(
  rt: Pick<AgentRuntime, "readChat">,
  conversationId: number,
  steps: readonly SettledStep[],
  startedAt?: number,
): Promise<void> {
  let read: Promise<ChatState> | undefined;
  let owner: Promise<ConversationOwner | undefined> | undefined;
  const settled: SettledConversation = {
    conversationId,
    chat: () => (read ??= rt.readChat(conversationId)),
    owner: () => (owner ??= conversationOwner(conversationId)),
    ...(startedAt !== undefined ? { startedAt } : {}),
  };
  for (const step of steps) {
    try {
      await step.run(settled);
    } catch (error) {
      logger.warn({ error, conversationId, step: step.name }, "A settled-conversation step failed");
    }
  }
}

interface TurnOptions {
  notifier?: Notifier;
  listeners?: readonly PluginListeners[];
}

export interface TurnLifecycle {
  readonly hooks: AgentHooks;
  start(runtime: AgentRuntime, options?: TurnOptions): () => void;
}

type ListenerArgument<E extends ListenerEvent> = Parameters<NonNullable<Listeners[E]>>[0];

function emit<E extends ListenerEvent>(
  listeners: readonly PluginListeners[],
  event: E,
  payload: ListenerArgument<E>,
): void {
  for (const { id, on } of listeners) {
    const listener = on[event] as ((payload: ListenerArgument<E>) => unknown) | undefined;
    if (!listener) continue;
    void Promise.resolve()
      .then(() => listener(payload))
      .catch((error: unknown) =>
        logger.warn({ error, plugin: id, event }, "A plugin's listener failed"),
      );
  }
}

function failureOf(state: ChatState, startedAt: number): { error: string; model?: string } | null {
  const newest = state.messages.findLast((message) => message.role !== "marker");
  if (newest?.role === "user") {
    if (newest.status !== "unanswered" || newest.error === STOPPED_BEFORE_REPLY) return null;
    return { error: newest.error || "The model failed." };
  }
  if (newest?.role !== "assistant" || newest.createdAt < startedAt) return null;
  const error = finishedReplyOf(newest)?.error;
  if (error === undefined) return null;
  return { error, ...(newest.model ? { model: newest.model } : {}) };
}

export function logFailedTurnStep(): SettledStep {
  return {
    name: "failed turn log",
    async run({ conversationId, chat, owner, startedAt }) {
      if (startedAt === undefined) return;
      const failure = failureOf(await chat(), startedAt);
      if (!failure) return;
      const behind = await owner();
      logger.error(
        {
          error: { name: "BotTurnError", message: failure.error },
          conversationId,
          conversationKind: behind?.kind,
          botId: behind?.bot.id,
          ...(behind?.kind === "task" ? { taskId: behind.taskId } : {}),
          ...(behind?.kind === "routine" ? { routineId: behind.routineId } : {}),
          model: failure.model,
          durationMs: Date.now() - startedAt,
        },
        "Bot turn failed",
      );
    },
  };
}

function settledSteps(runtime: AgentRuntime, options: TurnOptions): SettledStep[] {
  const deliveries = createDeliveries(runtime);
  return [
    logFailedTurnStep(),
    {
      name: "deliveries",
      run: ({ conversationId, chat }) => deliveries.answer(conversationId, chat),
      sweep: () => deliveries.sweep(),
    },
    botListStep(),
    runNotificationsStep(options.notifier),
    ...(options.listeners ?? []).flatMap(({ id, on }) => {
      const ended = on["turn.ended"];
      if (!ended) return [];
      return [
        {
          name: `${id} plugin`,
          run: async ({ conversationId, chat, startedAt }: SettledConversation) =>
            ended({ conversationId, chat, ...(startedAt !== undefined ? { startedAt } : {}) }),
        },
      ];
    }),
  ];
}

export function turnLifecycle(): TurnLifecycle {
  let listeners: readonly PluginListeners[] = [];
  return {
    hooks: {
      id: "plugin-listeners",
      received: (message) => emit(listeners, "message.received", message),
      after: (call, result) =>
        emit(listeners, "tool.finished", {
          conversationId: call.conversationId,
          name: call.name,
          isError: result.isError,
        }),
    },
    start(runtime, options = {}) {
      const heard = options.listeners ?? [];
      listeners = heard;
      const steps = settledSteps(runtime, options);
      const turnBudget = turnBudgetOf(runtime);
      const starts = new Map<number, number>();
      const offActivity = runtime.onActivity((change) => {
        const conversationId = Number(change.conversation);
        if (change.busy) {
          if (starts.has(conversationId)) return;
          starts.set(conversationId, Date.now());
          emit(heard, "turn.started", { conversationId });
          return;
        }
        turnBudget.reset(conversationId);
        const startedAt = starts.get(conversationId);
        starts.delete(conversationId);
        void settle(runtime, conversationId, steps, startedAt);
      });
      const offWait = runtime.onWait((event) => {
        if (event.kind === "question") {
          emit(heard, event.change === "added" ? "question.waiting" : "question.answered", {
            conversationId: Number(event.conversation),
            taskId: event.task,
          });
          return;
        }
        emit(heard, event.change === "added" ? "approval.waiting" : "approval.answered", {
          conversationId: Number(event.conversation),
          taskId: event.task,
          ...(event.tool ? { tool: event.tool } : {}),
        });
      });
      for (const step of steps) {
        void step
          .sweep?.()
          .catch((error: unknown) =>
            logger.warn({ error, step: step.name }, "A settled-conversation boot sweep failed"),
          );
      }
      return () => {
        offActivity();
        offWait();
        if (listeners === heard) listeners = [];
      };
    },
  };
}
