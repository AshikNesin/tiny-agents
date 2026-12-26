import { trustOf, type Autonomy } from "../../../shared/autonomy";
import { parseJson, schemaFor } from "@tiny-agents/std";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import {
  MessageRefusedError,
  SKIP_REPLY,
  type AgentRuntime,
  type AttachmentRef,
  type BotAgentConfig,
  type ChatMessage,
  type ConversationRef,
  type EngineSubmission,
  type ToolPermission,
} from "@tiny-agents/agent";
import { db, bots } from "../../db";
import { reachedConnections, reachedSkills } from "./bot-reach";
import { effective } from "./tool-permissions";
import type { BotData } from "../../../shared/api/bots";
import type { BrowserProfile } from "../../../shared/api/live";
import { resolveAttachments } from "../uploads/uploads.attach";
import { sentInBot } from "../uploads/uploads.service";
import { ownerUserId, participantNames } from "../people/people.service";
import { botModelId, botToolkits, connectionCapabilityId, modelSeesImages } from "./bot-toolkits";

export interface BotRow {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  modelId: string | null;
  conversationId: string;
  chatStartedAt: Date;
  lastReadAt: Date | null;
  lastActivityAt: Date;
  lastMessagePreview: string | null;
  toolPermissions: string;
  memoryEnabled: boolean;
  autoReview: boolean;
  autonomy: Autonomy;
  yoloByDefault: boolean;
  memoryCapturedThrough: Date | null;
  pinnedAt: Date | null;
  isDefault: boolean;
  browserProfile: BrowserProfile;
  browserPlace: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Bot = BotData & Omit<BotRow, "toolPermissions">;

type ConnectionLink = {
  connectionId: string;
  connection: { slug: string; toolsCache: string; disabledTools: string };
};

export function conversationRef(stored: string): ConversationRef {
  return Number(stored);
}

export type BotWithLinks = BotRow & {
  skills?: { skillId: string }[];
  connections?: ConnectionLink[];
  guests?: { userId: number }[];
};

const withLinks = {
  guests: { columns: { userId: true } },
} as const;

const toolPermissionsSchema = schemaFor<Record<string, ToolPermission>>()(
  z.record(z.string(), z.enum(["allow", "ask", "off"])),
);

function storedToolPermissions(raw: string): Record<string, ToolPermission> {
  try {
    return parseJson("A bot's tool permissions", raw, toolPermissionsSchema);
  } catch {
    return {};
  }
}

export function toBot(row: BotWithLinks): Bot {
  const { skills, connections, guests, ...bot } = row;
  return {
    ...bot,
    toolPermissions: storedToolPermissions(row.toolPermissions),
    skillIds: skills?.map((link) => link.skillId) ?? [],
    connectionIds: connections?.map((link) => link.connectionId) ?? [],
    connectionCapabilities:
      connections?.map((link) => connectionCapabilityId(link.connection.slug)) ?? [],
    guestIds: guests?.map((link) => link.userId) ?? [],
  };
}

export async function findBotRow(id: string): Promise<BotWithLinks> {
  const bot = await db.query.bots.findFirst({ where: eq(bots.id, id), with: withLinks });
  if (!bot) throw Boom.notFound("Bot not found");
  const [connections, skills] = await Promise.all([reachedConnections(bot), reachedSkills(bot)]);
  return {
    ...bot,
    connections: connections.map(({ id: connectionId, slug, toolsCache, disabledTools }) => ({
      connectionId,
      connection: { slug, toolsCache, disabledTools },
    })),
    skills: skills.map((skill) => ({ skillId: skill.id })),
  };
}

export type BotConversationRuntime = Pick<
  AgentRuntime,
  "createConversation" | "configure" | "submit" | "catalog" | "setYolo" | "listCapabilities"
>;

export interface BotDraft {
  modelId: string | null;
  systemPrompt: string;
  toolPermissions: Record<string, ToolPermission>;
  autoReview?: boolean;
  autonomy?: Autonomy;
  yoloByDefault?: boolean;
}

const OWNER_CHAT_TOOLKIT = "questions";

export const UNATTENDED_TOKEN_BUDGET = 500_000;

interface UnattendedRun {
  guidance: string;
  budgetTokens: number;
  tools?: readonly string[];
  allow?: readonly string[];
  modelId?: string | null;
}

const BOT_MESSAGE_GUIDANCE =
  "This conversation answers one message from another bot, and nobody watches it live: you " +
  "cannot ask the owner anything here. It starts fresh: your chat with the owner is not here, " +
  "so work from what the message says. Your reply is relayed to the bot that wrote, so reply " +
  `with what it needs. This conversation is cut off after ${UNATTENDED_TOKEN_BUDGET.toLocaleString("en-US")} tokens.`;

type Unattended = false | "bot-message" | UnattendedRun;

function unattendedRun(unattended: Unattended): UnattendedRun | undefined {
  if (unattended === false) return undefined;
  if (unattended === "bot-message") {
    return { guidance: BOT_MESSAGE_GUIDANCE, budgetTokens: UNATTENDED_TOKEN_BUDGET };
  }
  return unattended;
}

type ConfigRuntime = Pick<AgentRuntime, "catalog"> &
  Partial<Pick<AgentRuntime, "listCapabilities">>;

function onlyTools(
  enabled: readonly string[],
  keep: readonly string[],
  rt: ConfigRuntime,
): Record<string, ToolPermission> {
  if (!rt.listCapabilities) {
    throw new Error("A run limited to its tools needs a runtime that lists capabilities");
  }
  const kept = new Set(keep);
  const ids = new Set(enabled);
  const off: Record<string, ToolPermission> = {};
  for (const capability of rt.listCapabilities()) {
    if (!ids.has(capability.id)) continue;
    for (const tool of capability.tools) {
      if (!kept.has(tool.name)) off[tool.name] = "off";
    }
  }
  return off;
}

function allowed(
  permissions: Record<string, ToolPermission>,
  allow: readonly string[],
): Record<string, ToolPermission> {
  const granted: Record<string, ToolPermission> = {};
  for (const name of allow) if (permissions[name] !== "off") granted[name] = "allow";
  return granted;
}

export function sharedChatGuidance(names: string[]): string {
  const people =
    names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names.join("");
  return (
    `This chat is shared by ${people}. Each message starts with its sender's name ` +
    `("Name: message"); keep track of who asked for what, and address people by name ` +
    `when it helps. Reply when someone talks to you, asks for something, or @mentions you. ` +
    `If people are only talking to each other, reply with exactly ${SKIP_REPLY} and nothing else.`
  );
}

function agentConfig(
  bot: BotDraft & { connections?: ConnectionLink[] },
  rt: ConfigRuntime,
  unattended: Unattended = false,
  participants: string[] = [],
  options: { autoReview?: boolean; trusted?: boolean } = {},
): BotAgentConfig {
  const run = unattendedRun(unattended);
  const autoReview = options.autoReview ?? unattended !== "bot-message";
  const trust =
    !run && options.trusted !== false && bot.autonomy ? trustOf(bot.autonomy) : undefined;
  const enabled = botToolkits(
    {
      modelId: bot.modelId,
      connections: bot.connections?.map((link) => link.connection),
    },
    rt.catalog,
  );
  const limited = run?.tools
    ? { ...bot.toolPermissions, ...onlyTools(enabled, run.tools, rt) }
    : bot.toolPermissions;
  const permissions = run?.allow ? { ...limited, ...allowed(limited, run.allow) } : limited;
  return {
    modelId: botModelId(rt.catalog, run?.modelId || bot.modelId),
    systemPrompt: run
      ? [bot.systemPrompt.trim(), run.guidance].filter(Boolean).join("\n\n")
      : participants.length > 0
        ? [bot.systemPrompt.trim(), sharedChatGuidance(participants)].filter(Boolean).join("\n\n")
        : bot.systemPrompt,
    capabilities: {
      enabled,
      permissions,
      ...(autoReview ? { autoReview: true } : {}),
      ...(trust ? { trust } : {}),
      ...(run ? { unattended: true, budgetTokens: run.budgetTokens } : {}),
    },
  };
}

async function rowConfig(
  row: BotWithLinks,
  rt: ConfigRuntime,
  unattended: Unattended = false,
): Promise<BotAgentConfig> {
  const participants =
    !unattended && (row.guests?.length ?? 0) > 0 ? await participantNames(row.id) : [];
  const bot = toBot(row);
  const toolPermissions = await effective(bot);
  return agentConfig(
    { ...bot, toolPermissions, connections: row.connections },
    rt,
    unattended,
    participants,
  );
}

export async function outsideCallerConfig(id: string, rt: ConfigRuntime): Promise<BotAgentConfig> {
  const row = await findBotRow(id);
  const bot = toBot(row);
  const toolPermissions = await effective(bot);
  const config = agentConfig(
    { ...bot, toolPermissions, systemPrompt: "", connections: row.connections },
    rt,
    false,
    [],
    { autoReview: false, trusted: false },
  );
  const capabilities = config.capabilities!;
  return {
    ...config,
    capabilities: {
      ...capabilities,
      autoReview: false,
      enabled: capabilities.enabled.filter((id) => id !== OWNER_CHAT_TOOLKIT),
    },
  };
}

export async function startBotConversation(
  bot: string | BotDraft,
  rt: BotConversationRuntime,
  options: { unattended?: Unattended } = {},
): Promise<string> {
  const unattended = options.unattended ?? false;
  const row = typeof bot === "string" ? await findBotRow(bot) : undefined;
  const config = row
    ? await rowConfig(row, rt, unattended)
    : agentConfig(bot as BotDraft, rt, unattended);
  const ref = await rt.createConversation(config);
  const yolo = (row ?? (bot as BotDraft)).yoloByDefault === true;
  if (yolo && !unattended) await rt.setYolo(ref, true, await ownerUserId());
  return String(ref);
}

export async function reconcileBotConversation(
  id: string,
  rt: Pick<BotConversationRuntime, "configure" | "catalog">,
  waiting?: ConversationRef,
): Promise<Bot> {
  const row = await findBotRow(id);
  const config = await rowConfig(row, rt);
  const main = conversationRef(row.conversationId);
  await rt.configure(main, config);
  if (waiting !== undefined && waiting !== main) await rt.configure(waiting, config);
  return toBot(row);
}

export interface BotSubmission {
  requestId: string;
  text: string;
  attachments?: string[];
  peer?: ChatMessage["peer"];
  author?: ChatMessage["author"];
  whenBusy?: "steer" | "followUp";
  spoken?: EngineSubmission["spoken"];
}

function refusedByPlugin(error: unknown): never {
  if (error instanceof MessageRefusedError) throw Boom.unprocessable(error.message);
  throw error;
}

export type SubmitTarget =
  | { unattendedConversationId: string; unattended?: "bot-message" }
  | { ownConversationId: string };

export async function submitToBot(
  id: string,
  submission: BotSubmission,
  rt: BotConversationRuntime,
  target?: SubmitTarget,
): Promise<{ bot: Bot; attachments?: AttachmentRef[] }> {
  const row = await findBotRow(id);
  const resolved = await resolveAttachments(submission, modelSeesImages(rt.catalog, row.modelId));
  await sentInBot(submission.attachments ?? [], row.id);
  const own = target !== undefined && "ownConversationId" in target ? target : undefined;
  const run = target !== undefined && "unattendedConversationId" in target ? target : undefined;
  const conversation = conversationRef(
    own?.ownConversationId ?? run?.unattendedConversationId ?? row.conversationId,
  );
  const keepsItsRun = run !== undefined && run.unattended === undefined;
  if (!keepsItsRun) {
    await rt.configure(conversation, await rowConfig(row, rt, run?.unattended ?? false));
  }
  await rt
    .submit(conversation, {
      requestId: submission.requestId,
      text: resolved.text,
      ...(resolved.images ? { images: resolved.images } : {}),
      ...(resolved.attachments ? { attachments: resolved.attachments } : {}),
      ...(submission.peer ? { peer: submission.peer } : {}),
      ...(submission.author ? { author: submission.author } : {}),
      ...(submission.whenBusy ? { whenBusy: submission.whenBusy } : {}),
      ...(submission.spoken ? { spoken: submission.spoken } : {}),
    })
    .catch(refusedByPlugin);
  return {
    bot: toBot(row),
    ...(resolved.attachments ? { attachments: resolved.attachments } : {}),
  };
}
