import type { AgentChange, EntryRecord, Harness } from "@earendil-works/pi-durable";
import type { AgentEngineKind, ModelCatalog, ModelRoute, TestResult } from "@tiny-agents/models";
import type { Capability } from "./capabilities";
import type { ToolGate } from "./gate";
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

export interface AgentEngine {
  readonly kind: AgentEngineKind;
  start(): Promise<void>;
  configure(ref: ConversationRef, compiled: CompiledConversation): Promise<void>;
  runs(ref: ConversationRef): boolean;
  submit(ref: ConversationRef, input: EngineSubmission): Promise<"accepted" | "unavailable">;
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
  harness: Harness;
  gate: ToolGate;
  storePath: string | undefined;
  catalog(): ModelCatalog;
  capabilities(): ReadonlyMap<string, Capability>;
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
  traceRecord?(entry: EntryRecord): HarnessTraceRecord | undefined;
  probe?(): Promise<TestResult>;
}

export interface HarnessPlugin {
  readonly kind: AgentEngineKind;
  open(host: EngineHost): HarnessEngine;
}
