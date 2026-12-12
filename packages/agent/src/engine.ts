import type { AgentChange } from "@earendil-works/pi-durable";
import type { AgentEngineKind, ModelCatalog, ModelRoute, TestResult } from "@tiny-agents/models";
import type { CapabilitySelection } from "./capabilities";
import type { HarnessEntry, HarnessStore, HarnessToolSurface } from "./harness-host";
import type { GateUserMessage, Permissions } from "./policy";
import type { HarnessTraceRecord } from "./trace";
import type {
  BotAgentConfig,
  AttachmentRef,
  ChatEvent,
  ChatMessage,
  ChatState,
  ChatSubscription,
  ConversationRef,
  WithdrawOutcome,
} from "./types";

export class ConversationNotFoundError extends Error {
  constructor(ref: ConversationRef) {
    super(`Conversation ${ref} not found`);
    this.name = "ConversationNotFoundError";
  }
}

export interface CompiledConversation {
  change: AgentChange;
  permissions?: Permissions;
  engine?: { kind: AgentEngineKind; config: unknown };
}

export interface EngineSubmission {
  requestId: string;
  text: string;
  images?: { data: string; mimeType: string }[];
  attachments?: AttachmentRef[];
  peer?: ChatMessage["peer"];
  author?: ChatMessage["author"];
  whenBusy?: "steer" | "followUp";
}

export interface EnginePost {
  requestId: string;
  text: string;
  context: string;
}

export interface AgentEngine {
  readonly kind: AgentEngineKind;
  start(): Promise<void>;
  configure(ref: ConversationRef, compiled: CompiledConversation): Promise<void>;
  runs(ref: ConversationRef): boolean;
  submit(ref: ConversationRef, input: EngineSubmission): Promise<"accepted" | "unavailable">;
  post?(ref: ConversationRef, input: EnginePost): Promise<void>;
  abort(ref: ConversationRef): Promise<void>;
  withdraw(ref: ConversationRef, requestId: string): Promise<WithdrawOutcome>;
  read(ref: ConversationRef): Promise<ChatState>;
  watch(
    ref: ConversationRef,
    listener: (events: ChatEvent[]) => void | Promise<void>,
    options: { window?: number },
  ): Promise<ChatSubscription>;
  userMessages(ref: ConversationRef): Promise<readonly GateUserMessage[]>;
  busy(ref: ConversationRef): boolean;
  close(): Promise<void>;
}

export interface EngineHost {
  store: HarnessStore;
  tools(selection: CapabilitySelection | undefined): HarnessToolSurface;
  turnEnded(ref: ConversationRef): void;
  storePath: string | undefined;
  catalog(): ModelCatalog;
  submitToPi(ref: ConversationRef, input: EngineSubmission): Promise<void>;
  busyChanged(ref: ConversationRef): void;
  report(error: unknown): void;
}

export interface HarnessCompiled {
  standIn: ModelRoute;
  config: unknown;
}

export interface HarnessEngine extends AgentEngine {
  compile(config: BotAgentConfig, route: ModelRoute): HarnessCompiled;
  traceRecord?(entry: HarnessEntry): HarnessTraceRecord | undefined;
  probe?(): Promise<TestResult>;
}

export interface HarnessPlugin {
  readonly kind: AgentEngineKind;
  open(host: EngineHost): HarnessEngine;
}
