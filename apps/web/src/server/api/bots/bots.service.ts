import { eq, ne } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { AgentRuntime, type AttachmentRef } from "@tiny-agents/agent";
import { DEFAULT_AUTONOMY } from "../../../shared/autonomy";
import { db, bots, promptRevisions } from "../../db";
import { reachBot, setBotReach } from "./bot-reach";
import { assertBotNameFree, requireBot } from "./bots.identity";
import { getAgentRuntime } from "./bots.runtime";
import { releaseBot } from "./bot-resources";
import { leaveBrowser } from "../live/browser.sessions";
import { browserTargetForBot } from "../live/browser.targets";
import { botBrowserPlaces } from "../live/browser-places";
import {
  findBotRow,
  startBotConversation,
  reconcileBotConversation,
  toBot,
  type Bot,
} from "./bots.conversation";
import type { CreateBotDTO, UpdateBotDTO } from "./bots.schema";
import { previewText } from "./bots.list";
import type { Viewer } from "../people/access";
import { markGuestRead, setBotGuests } from "../people/people.service";

export type BotAgentRuntime = Pick<
  AgentRuntime,
  | "createConversation"
  | "configure"
  | "submit"
  | "abort"
  | "withdraw"
  | "readChatPage"
  | "readChat"
  | "catalog"
  | "busyConversations"
  | "listCapabilities"
  | "pendingApprovals"
  | "decideApproval"
  | "yolo"
  | "setYolo"
  | "pendingQuestions"
  | "answerQuestions"
  | "dismissQuestions"
  | "isBusy"
  | "fork"
  | "resetContext"
>;

function runtime(): BotAgentRuntime {
  return getAgentRuntime();
}

export async function getBot(id: string): Promise<Bot> {
  return toBot(await findBotRow(id));
}

export async function createBot(data: CreateBotDTO, rt: BotAgentRuntime = runtime()) {
  if (!rt.catalog.get(data.modelId)) {
    throw Boom.badRequest("Unknown model. Pick one set up in Settings → Models.");
  }
  await assertBotNameFree(data.name);
  checkBrowserPlace(data.browserPlace ?? null, data.guestIds ?? []);
  const toolPermissions = data.toolPermissions ?? {};
  const conversationId = await startBotConversation(
    {
      modelId: data.modelId,
      systemPrompt: data.systemPrompt,
      toolPermissions,
      autoReview: data.autoReview,
      autonomy: data.autonomy ?? DEFAULT_AUTONOMY,
      yoloByDefault: data.yoloByDefault,
    },
    rt,
  );
  const [row] = await db
    .insert(bots)
    .values({
      name: data.name,
      description: data.description,
      systemPrompt: data.systemPrompt,
      modelId: data.modelId,
      conversationId,
      chatStartedAt: new Date(),
      toolPermissions: JSON.stringify(toolPermissions),
      ...(data.memoryEnabled !== undefined ? { memoryEnabled: data.memoryEnabled } : {}),
      ...(data.autoReview !== undefined ? { autoReview: data.autoReview } : {}),
      ...(data.autonomy !== undefined ? { autonomy: data.autonomy } : {}),
      ...(data.yoloByDefault !== undefined ? { yoloByDefault: data.yoloByDefault } : {}),
      ...(data.browserProfile !== undefined ? { browserProfile: data.browserProfile } : {}),
      ...(data.browserPlace !== undefined ? { browserPlace: data.browserPlace } : {}),
    })
    .returning();
  if (!row) throw new Error("Bot insert returned no row");
  if (data.guestIds?.length) await setBotGuests(row.id, data.guestIds);
  await setLinks(row.id, data.skillIds, data.connectionIds);
  return reconcileBotConversation(row.id, rt);
}

function checkBrowserPlace(place: string | null, guestIds: readonly number[]): void {
  if (place === null) return;
  const offered = botBrowserPlaces().find((candidate) => candidate.id === place);
  if (!offered) throw Boom.badRequest(`No plugin offers a bot the browser "${place}".`);
  if (guestIds.length === 0) return;
  throw Boom.badRequest(
    `A shared bot can't use ${offered.label}: its guests would act with your logins. Stop sharing the bot, or give it the server's browser.`,
  );
}

async function setLinks(botId: string, skillIds?: string[], connectionIds?: string[]) {
  if (!skillIds && !connectionIds) return;
  const bot = await reachBot(botId);
  if (!bot) return;
  if (skillIds) await setBotReach("skills", bot, skillIds);
  if (connectionIds) await setBotReach("connections", bot, connectionIds);
}

export async function updateBot(id: string, data: UpdateBotDTO, rt: BotAgentRuntime = runtime()) {
  const before = await findBotRow(id);
  const memoryResumed = data.memoryEnabled === true && !before.memoryEnabled;
  if (data.modelId !== undefined && !rt.catalog.get(data.modelId)) {
    throw Boom.badRequest("Unknown model. Pick one set up in Settings → Models.");
  }
  if (data.name !== undefined) await assertBotNameFree(data.name, id);
  const browserPlace = data.browserPlace === undefined ? before.browserPlace : data.browserPlace;
  checkBrowserPlace(
    browserPlace,
    data.guestIds ?? before.guests?.map((guest) => guest.userId) ?? [],
  );
  await setLinks(id, data.skillIds, data.connectionIds);
  if (data.guestIds !== undefined) await setBotGuests(id, data.guestIds);
  if (data.systemPrompt !== undefined && data.systemPrompt !== before.systemPrompt) {
    await db
      .insert(promptRevisions)
      .values({ botId: id, prompt: data.systemPrompt, source: "manual" });
  }
  await updateBotRow(id, {
    ...(data.toolPermissions !== undefined
      ? { toolPermissions: JSON.stringify(data.toolPermissions) }
      : {}),
    ...(data.name !== undefined ? { name: data.name } : {}),
    ...(data.description !== undefined ? { description: data.description } : {}),
    ...(data.systemPrompt !== undefined ? { systemPrompt: data.systemPrompt } : {}),
    ...(data.modelId !== undefined ? { modelId: data.modelId } : {}),
    ...(data.memoryEnabled !== undefined ? { memoryEnabled: data.memoryEnabled } : {}),
    ...(memoryResumed ? { memoryCapturedThrough: new Date() } : {}),
    ...(data.autoReview !== undefined ? { autoReview: data.autoReview } : {}),
    ...(data.autonomy !== undefined ? { autonomy: data.autonomy } : {}),
    ...(data.yoloByDefault !== undefined ? { yoloByDefault: data.yoloByDefault } : {}),
    ...(data.browserProfile !== undefined ? { browserProfile: data.browserProfile } : {}),
    ...(data.browserPlace !== undefined ? { browserPlace: data.browserPlace } : {}),
  });
  if (browserPlace !== before.browserPlace) await leaveBrowser(browserTargetForBot(before));
  return reconcileBotConversation(id, rt);
}

export async function updateBotRow(
  id: string,
  data: Partial<typeof bots.$inferInsert>,
): Promise<void> {
  const changes = Object.fromEntries(
    Object.entries(data).filter(([, value]) => value !== undefined),
  ) as Partial<typeof bots.$inferInsert>;
  if (Object.keys(changes).length === 0) {
    await requireBot(id, () => Boom.notFound("Record not found"));
    return;
  }
  const [updated] = await db
    .update(bots)
    .set(changes)
    .where(eq(bots.id, id))
    .returning({ id: bots.id });
  if (!updated) throw Boom.notFound("Record not found");
}

export async function deleteBot(id: string, rt: BotAgentRuntime = runtime()) {
  return toBot(await releaseBot(id, rt));
}

export async function setPinned(id: string, pinned: boolean) {
  const row = await findBotRow(id);
  const pinnedAt = pinned ? (row.pinnedAt ?? new Date()) : null;
  await updateBotRow(id, { pinnedAt });
  return getBot(id);
}

export async function setDefault(id: string, isDefault: boolean) {
  await findBotRow(id);
  db.transaction((tx) => {
    if (isDefault) tx.update(bots).set({ isDefault: false }).where(ne(bots.id, id)).run();
    tx.update(bots).set({ isDefault }).where(eq(bots.id, id)).run();
  });
  return getBot(id);
}

export async function markRead(id: string, viewer: Viewer) {
  await findBotRow(id);
  if (viewer.kind === "guest") await markGuestRead(id, viewer.userId);
  else await updateBotRow(id, { lastReadAt: new Date() });
  return getBot(id);
}

export async function touchBot(id: string, text: string, attachments?: AttachmentRef[]) {
  await updateBotRow(id, {
    lastActivityAt: new Date(),
    lastMessagePreview: previewText(text, attachments),
  });
}
