import type {
  Capability,
  ChatPage,
  ChatState,
  OwnerAnswer,
  ToolPermission,
} from "@tiny-agents/agent";
import type { BotListEntry as BotListEntryData } from "../bot-list";
import type { BotStreamEvent, EventsFeedEvent, RoutineRunCard } from "../bot-stream";
import type { Autonomy } from "../autonomy";
import type { Jsonified } from "../json";
import type { Deleted } from "./common";
import { endpoint, page, stream } from "./endpoint";
import type { BrowserProfile } from "./live";
import type { ModelsResponse } from "./models";

export type BotListEntry = Jsonified<BotListEntryData>;

export interface BotData {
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
  toolPermissions: Record<string, ToolPermission>;
  skillIds: string[];
  connectionIds: string[];
  connectionCapabilities: string[];
  guestIds: number[];
}

export type Bot = Jsonified<BotData>;

export interface BotCreateBody {
  name: string;
  description?: string;
  systemPrompt?: string;
  modelId: string;
  toolPermissions?: Record<string, ToolPermission>;
  skillIds?: string[];
  connectionIds?: string[];
  guestIds?: number[];
  memoryEnabled?: boolean;
  autoReview?: boolean;
  autonomy?: Autonomy;
  yoloByDefault?: boolean;
  browserProfile?: BrowserProfile;
  browserPlace?: string | null;
}

export type BotUpdateBody = Partial<BotCreateBody>;

export type CapabilityInfo = Omit<Capability, "extension">;

export interface CapabilityList {
  capabilities: CapabilityInfo[];
}

export interface SendMessageBody {
  requestId: string;
  text: string;
  mentions?: string[];
  attachments?: string[];
  tools?: string[];
  whenBusy?: "steer" | "followUp";
}

export interface ApprovalBody {
  decision: "approved" | "denied";
  alwaysAllow?: string;
  everyBot?: boolean;
  grant?: boolean;
}

export type AnswerQuestionsBody = { answers: OwnerAnswer[] } | { dismissed: true };

export interface PinBody {
  pinned: boolean;
}

export interface DefaultBotBody {
  isDefault: boolean;
}

export interface YoloBody {
  on: boolean;
}

export interface YoloState {
  on: boolean;
  approved: number[];
}

export type HistoryPage = ChatPage;

export interface PastChatData {
  id: string;
  title: string | null;
  startedAt: Date;
  endedAt: Date;
  lastMessagePreview: string | null;
  messageCount: number;
}

export type PastChat = Jsonified<PastChatData>;

interface PastChatListData {
  chats: PastChatData[];
}

export type PastChatList = Jsonified<PastChatListData>;

export interface PastChatViewData {
  chat: PastChatData;
  state: ChatState;
  runs: RoutineRunCard[];
}

export type PastChatView = Jsonified<PastChatViewData>;

export interface HistoryQuery {
  before: string;
  limit?: number;
}

export interface ChatSearchQuery {
  q: string;
}

export interface ChatSearchHit {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
}

export interface ChatSearchResult {
  hits: ChatSearchHit[];
}

export interface RewindBody {
  at: string;
}

export interface ToolChoice {
  name: string;
  label: string;
  description: string;
  connection: { slug: string; name: string };
}

export const toolImage = page("/bots/:id/tool-images/:callId");
export const pastChatToolImage = page("/bots/:id/chats/:chatId/tool-images/:callId");

export const botStreams = {
  events: stream<EventsFeedEvent>()("/events"),
  chat: stream<BotStreamEvent>()("/bots/:id/stream"),
};

export interface ApprovalIntent {
  intent: string | null;
}

export const botEndpoints = {
  models: endpoint<ModelsResponse>()("get", "/models"),
  capabilities: endpoint<CapabilityList>()("get", "/capabilities"),
  create: endpoint<Bot, BotCreateBody>()("post", "/bots"),
  list: endpoint<BotListEntry[]>()("get", "/bots"),
  get: endpoint<Bot>()("get", "/bots/:id"),
  update: endpoint<Bot, BotUpdateBody>()("patch", "/bots/:id"),
  remove: endpoint<Bot>()("delete", "/bots/:id"),
  history: endpoint<HistoryPage | undefined, undefined, HistoryQuery>()(
    "get",
    "/bots/:id/messages",
  ),
  send: endpoint<{ submitted: true }, SendMessageBody>()("post", "/bots/:id/messages"),
  searchChat: endpoint<ChatSearchResult, undefined, ChatSearchQuery>()("get", "/bots/:id/search"),
  tools: endpoint<ToolChoice[]>()("get", "/bots/:id/tools"),
  withdraw: endpoint<{ withdrawn: true }>()("delete", "/bots/:id/messages/:requestId"),
  abort: endpoint<{ aborted: true }>()("post", "/bots/:id/abort"),
  reset: endpoint<Bot>()("post", "/bots/:id/reset"),
  resetContext: endpoint<Bot>()("post", "/bots/:id/reset-context"),
  rewind: endpoint<Bot, RewindBody>()("post", "/bots/:id/rewind"),
  pastChats: endpoint<PastChatList>()("get", "/bots/:id/chats"),
  pastChat: endpoint<PastChatView>()("get", "/bots/:id/chats/:chatId"),
  pastChatHistory: endpoint<HistoryPage, undefined, HistoryQuery>()(
    "get",
    "/bots/:id/chats/:chatId/messages",
  ),
  continuePastChat: endpoint<Bot>()("post", "/bots/:id/chats/:chatId/continue"),
  deletePastChat: endpoint<Deleted>()("delete", "/bots/:id/chats/:chatId"),
  decideApproval: endpoint<{ decided: ApprovalBody["decision"] }, ApprovalBody>()(
    "post",
    "/bots/:id/approvals/:taskId",
  ),
  approvalIntent: endpoint<ApprovalIntent>()("get", "/bots/:id/approvals/:taskId/intent"),
  answerQuestions: endpoint<{ answered: true } | { dismissed: true }, AnswerQuestionsBody>()(
    "post",
    "/bots/:id/questions/:taskId",
  ),
  pin: endpoint<Bot, PinBody>()("post", "/bots/:id/pin"),
  setDefault: endpoint<Bot, DefaultBotBody>()("put", "/bots/:id/default"),
  everyBotTools: endpoint<Record<string, ToolPermission>>()("get", "/tool-permissions"),
  forgetEveryBotTool: endpoint<Record<string, ToolPermission>>()(
    "delete",
    "/tool-permissions/:tool",
  ),
  setYolo: endpoint<YoloState, YoloBody>()("put", "/bots/:id/yolo"),
  read: endpoint<Bot>()("post", "/bots/:id/read"),
};
