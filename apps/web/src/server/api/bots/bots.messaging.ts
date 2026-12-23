import { and, asc, eq, gte, ne, notExists } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { sanitizePeerText, type BotMessagingStore } from "@tiny-agents/agent";
import { formatPeerEnvelope } from "@tiny-agents/agent/peer-envelope";
import { botGuests, botMessages, bots, db } from "../../db";
import { createDeliveries, type DeliveryRuntime } from "./bots.delivery";
import { conversationOwner, ownerAttends } from "./bots.owner";
import { botByName } from "./bots.identity";
import { app } from "../../app-root";

type DeliverReason = "unknown_bot" | "self" | "loop" | "budget" | "shared";

const LOOP_WINDOW_MS = 10 * 60 * 1000;
const LOOP_LIMIT = 8;
const TURN_LIMIT = 3;

export interface TurnBudget {
  count(conversationId: number): number;
  charge(conversationId: number): void;
  reset(conversationId: number): void;
}

export function turnBudgetOf(rt: object): TurnBudget {
  const turnBudgets = app().turnBudgets;
  let budget = turnBudgets.get(rt);
  if (!budget) {
    const sendsThisTurn = new Map<number, number>();
    budget = {
      count: (conversationId) => sendsThisTurn.get(conversationId) ?? 0,
      charge: (conversationId) =>
        void sendsThisTurn.set(conversationId, (sendsThisTurn.get(conversationId) ?? 0) + 1),
      reset: (conversationId) => void sendsThisTurn.delete(conversationId),
    };
    turnBudgets.set(rt, budget);
  }
  return budget;
}

function reachableFrom(senderBotId: string) {
  const senderGuests = alias(botGuests, "sender_guests");
  const targetGuests = alias(botGuests, "target_guests");
  return notExists(
    db
      .select({ userId: senderGuests.userId })
      .from(senderGuests)
      .where(
        and(
          eq(senderGuests.botId, senderBotId),
          notExists(
            db
              .select({ userId: targetGuests.userId })
              .from(targetGuests)
              .where(
                and(eq(targetGuests.botId, bots.id), eq(targetGuests.userId, senderGuests.userId)),
              ),
          ),
        ),
      ),
  );
}

export type BotMessagingRuntime = DeliveryRuntime;

async function reaches(senderBotId: string, targetBotId: string): Promise<boolean> {
  const reached = await db.query.bots.findFirst({
    where: and(eq(bots.id, targetBotId), reachableFrom(senderBotId)),
    columns: { id: true },
  });
  return reached !== undefined;
}

export function createBotMessagingStore(rt: BotMessagingRuntime): BotMessagingStore {
  async function senderOf(conversationId: number) {
    const owner = await conversationOwner(conversationId);
    if (!owner) return null;
    return {
      id: owner.bot.id,
      name: owner.bot.name,
      unattended: !ownerAttends(owner),
      shared: owner.kind === "chat" && owner.bot.shared,
    };
  }

  const turnBudget = turnBudgetOf(rt);
  const deliveries = createDeliveries(rt);
  return {
    async deliver(input) {
      const sender = await senderOf(input.conversationId);
      if (!sender) return { delivered: false, reason: "unknown_bot" as DeliverReason };
      const target = await botByName(input.toName);
      if (!target) return { delivered: false, reason: "unknown_bot" };
      if (target.id === sender.id) return { delivered: false, reason: "self" };
      if (sender.shared && !(await reaches(sender.id, target.id))) {
        return { delivered: false, reason: "shared" };
      }

      const outcome = await deliveries.deliver<DeliverReason>(
        {
          requestId: input.requestId,
          kind: "send",
          toBotId: target.id,
          fromBotId: sender.id,
          replyToBotId: sender.unattended ? null : sender.id,
          text: input.text,
          prompt: formatPeerEnvelope({
            kind: "message",
            name: sender.name,
            text: sanitizePeerText(input.text),
          }),
          peer: { kind: "message", name: sender.name },
          sourceKey: input.sourceKey,
        },
        async () => {
          const since = new Date(Date.now() - LOOP_WINDOW_MS);
          const recent = await db.$count(
            botMessages,
            and(
              eq(botMessages.fromBotId, sender.id),
              eq(botMessages.toBotId, target.id),
              eq(botMessages.kind, "send"),
              gte(botMessages.createdAt, since),
            ),
          );
          if (recent >= LOOP_LIMIT) return "loop";
          if (turnBudget.count(input.conversationId) >= TURN_LIMIT) return "budget";
          turnBudget.charge(input.conversationId);
          return undefined;
        },
      );
      if (outcome.status === "refused") return { delivered: false, reason: outcome.reason };
      if (outcome.status === "replayed") return { delivered: true };
      return { delivered: true, ...(outcome.queued ? { queued: true } : {}) };
    },

    async roster(conversationId) {
      const me = await senderOf(conversationId);
      return db
        .select({ name: bots.name, description: bots.description })
        .from(bots)
        .where(
          and(me ? ne(bots.id, me.id) : undefined, me?.shared ? reachableFrom(me.id) : undefined),
        )
        .orderBy(asc(bots.name));
    },
  };
}
