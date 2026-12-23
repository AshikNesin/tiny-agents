import { createNamespaceKv } from "@groot/core/kv";
import type { ConversationRef, ToolPermission } from "@tiny-agents/agent";
import { db, bots } from "../../db";
import { reconcileBotConversation, toBot, type BotConversationRuntime } from "./bots.conversation";
import { updateBotRow } from "./bots.service";

type Permissions = Record<string, ToolPermission>;

type ReconfigureRuntime = Pick<BotConversationRuntime, "configure" | "catalog">;

const store = () => createNamespaceKv("TOOLS");

export async function ownerToolPermissions(): Promise<Permissions> {
  return (await store().get<Permissions>("permissions")) ?? {};
}

export async function setOwnerToolPermissions(permissions: Permissions): Promise<Permissions> {
  await store().set("permissions", permissions);
  return permissions;
}

export async function effective(bot: { toolPermissions: Permissions }): Promise<Permissions> {
  return { ...(await ownerToolPermissions()), ...bot.toolPermissions };
}

async function reconfigure(
  ids: string[],
  rt: ReconfigureRuntime,
  waiting?: { botId: string; ref: ConversationRef | undefined },
): Promise<void> {
  for (const id of ids) {
    await reconcileBotConversation(id, rt, id === waiting?.botId ? waiting.ref : undefined);
  }
}

async function everyBotId(): Promise<string[]> {
  return (await db.select({ id: bots.id }).from(bots)).map((row) => row.id);
}

export async function allow(
  bot: { id: string; toolPermissions: Permissions },
  tool: string,
  scope: "bot" | "everyBot",
  rt: ReconfigureRuntime,
  waiting?: ConversationRef,
): Promise<void> {
  const { [tool]: _own, ...rest } = bot.toolPermissions;
  const own = scope === "bot" ? { ...rest, [tool]: "allow" } : rest;
  if (scope === "everyBot") {
    await setOwnerToolPermissions({ ...(await ownerToolPermissions()), [tool]: "allow" });
  }
  await updateBotRow(bot.id, { toolPermissions: JSON.stringify(own) });
  const ids = scope === "bot" ? [bot.id] : await everyBotId();
  await reconfigure(ids, rt, { botId: bot.id, ref: waiting });
}

export async function forgetAllowedTools(gone: (tool: string) => boolean): Promise<void> {
  const forgotten = ([tool, chosen]: [string, ToolPermission]) => chosen === "allow" && gone(tool);
  const without = (permissions: Permissions): Permissions | null => {
    const all = Object.entries(permissions);
    return all.some(forgotten)
      ? Object.fromEntries(all.filter((entry) => !forgotten(entry)))
      : null;
  };
  const everyBot = without(await ownerToolPermissions());
  if (everyBot) await setOwnerToolPermissions(everyBot);
  for (const row of await db.select().from(bots)) {
    const own = without(toBot(row).toolPermissions);
    if (own) await updateBotRow(row.id, { toolPermissions: JSON.stringify(own) });
  }
}

export async function forget(tool: string, rt: ReconfigureRuntime): Promise<Permissions> {
  const { [tool]: _forgotten, ...rest } = await ownerToolPermissions();
  await setOwnerToolPermissions(rest);
  await reconfigure(await everyBotId(), rt);
  return rest;
}
