import { and, eq } from "drizzle-orm";
import type { AgentRuntime } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import { db, botMessages, bots } from "../../db";
import { pluginConversationOwner } from "../../plugins";

export interface ConversationBot {
  id: string;
  name: string;
  modelId: string | null;
  browserProfile: string;
  browserPlace: string | null;
  memoryEnabled: boolean;
  shared: boolean;
}

export type ConversationOwner =
  | { kind: "chat"; bot: ConversationBot }
  | { kind: "routine"; bot: ConversationBot; routineId: string }
  | { kind: "task"; bot: ConversationBot; taskId: string }
  | { kind: "delivery"; bot: ConversationBot; deliveryId: string }
  | { kind: "coding"; bot: ConversationBot; handoffId: string }
  | { kind: "outside"; bot: ConversationBot; caller: string };

export function ownerAttends(owner: ConversationOwner): boolean {
  return owner.kind === "chat" || owner.kind === "task";
}

const botColumns = {
  id: true,
  name: true,
  modelId: true,
  browserProfile: true,
  browserPlace: true,
  memoryEnabled: true,
} as const;

const sharedWith = { guests: { columns: { userId: true }, limit: 1 } } as const;

export const ownerBot = { columns: botColumns, with: sharedWith } as const;

export function conversationBot(row: {
  id: string;
  name: string;
  modelId: string | null;
  browserProfile: string;
  browserPlace: string | null;
  memoryEnabled: boolean;
  guests: { userId: number }[];
}): ConversationBot {
  const { guests, ...bot } = row;
  const shared = guests.length > 0;
  return { ...bot, memoryEnabled: bot.memoryEnabled && !shared, shared };
}

export async function conversationOwner(
  conversation: number | string,
): Promise<ConversationOwner | undefined> {
  const ref = String(conversation);
  const bot = await db.query.bots.findFirst({
    where: eq(bots.conversationId, ref),
    ...ownerBot,
  });
  if (bot) return { kind: "chat", bot: conversationBot(bot) };
  const owned = await pluginConversationOwner(ref);
  if (owned) return owned;
  const delivery = await db.query.botMessages.findFirst({
    where: and(eq(botMessages.conversationId, ref), eq(botMessages.ownConversation, true)),
    columns: { id: true },
    with: { to: ownerBot },
  });
  return delivery
    ? { kind: "delivery", bot: conversationBot(delivery.to), deliveryId: delivery.id }
    : undefined;
}

function ownerUnknown(conversation: number | string, error: unknown): undefined {
  logger.warn(
    { error, conversation },
    "Could not look up a conversation's owner; treating it as disabled",
  );
  return undefined;
}

export async function ownerOrNone(
  conversation: number | string,
): Promise<ConversationOwner | undefined> {
  try {
    return await conversationOwner(conversation);
  } catch (error) {
    return ownerUnknown(conversation, error);
  }
}

export async function chatOwner(
  conversation: number | string,
): Promise<ConversationBot | undefined> {
  const owner = await ownerOrNone(conversation);
  return owner?.kind === "chat" ? owner.bot : undefined;
}

export type ChatReader = Pick<AgentRuntime, "readChat">;

export async function isUnattended(
  conversation: number,
  runtime: ChatReader,
  owner?: ConversationOwner | null,
): Promise<boolean> {
  try {
    const resolved = owner === undefined ? await conversationOwner(conversation) : owner;
    if (
      resolved?.kind === "routine" ||
      resolved?.kind === "delivery" ||
      resolved?.kind === "coding"
    ) {
      return true;
    }
    if (resolved?.kind === "outside") return false;
    const state = await runtime.readChat(conversation);
    const last = state.messages.findLast((message) => message.role === "user");
    if (!last) return true;
    return last.peer !== undefined;
  } catch {
    return true;
  }
}

export type OwnerTurn =
  | { status: "disabled" }
  | { status: "unattended" | "shared" | "outside" | "owner"; owner: ConversationOwner };

export async function ownerTurnOf(
  conversation: number,
  runtime: () => ChatReader,
): Promise<OwnerTurn> {
  const owner = await ownerOrNone(conversation);
  if (!owner) return { status: "disabled" };
  if (owner.kind === "outside") return { status: "outside", owner };
  const reader: ChatReader = { readChat: (ref) => runtime().readChat(ref) };
  if (await isUnattended(conversation, reader, owner)) return { status: "unattended", owner };
  if (owner.bot.shared) return { status: "shared", owner };
  return { status: "owner", owner };
}

export async function isOwnerTurn(
  conversation: number,
  runtime: () => ChatReader,
): Promise<boolean> {
  return (await ownerTurnOf(conversation, runtime)).status === "owner";
}
