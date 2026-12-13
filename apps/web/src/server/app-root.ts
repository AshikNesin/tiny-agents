import type { JWK } from "jose";
import { env } from "@groot/core/env";
import { WaitTracker, type AgentRuntime, type BotMessagingStore } from "@tiny-agents/agent";
import type { AssistantsState } from "./api/assistants/assistants.service";
import type { BrowserSessions } from "@tiny-agents/sandbox/browser";
import type { HostKeyStore, SandboxConnection } from "@tiny-agents/sandbox";
import type { TerminalService } from "@tiny-agents/sandbox/terminal";
import type { ComputerSessions } from "@tiny-agents/sandbox/computer";
import type { UpdateStatus } from "../shared/local-updates";
import type { TurnBudget } from "./api/bots/bots.messaging";
import type { BotChatEvent } from "./api/bots/bots.events";
import type { SseStream } from "./api/bots/bots.sse";
import type { SideCaller } from "./api/bots/side-call";
import type { ClaudeWorkerSlot } from "./api/claude-code/claude-code.worker";
import type { AppAuth } from "@tiny-agents/github";
import type { CodeGitHub } from "./api/code/code.github";
import type { CodeHub } from "./api/code/code.hub";
import type { HarnessInstance } from "@tiny-agents/code/server";
import type { ProviderKindOwner } from "./plugins";
import type { CodeChanges } from "./api/code/code.changes";
import type { WorktreeLender } from "./api/code/code.worktrees";
import type { WorkerSignInAttempt } from "./api/code/worker-sign-in";
import type { CodeReviewRow } from "./db";
import type { ConnectionManager } from "./api/connections/connections.manager";
import type { HeldLiveAccess } from "./api/people/live-access";
import type { VaultAlertSink } from "./api/vault/vault.alerts";
import type { SupervisorChannel } from "./api/system/updates.service";
import type { VapidKeys } from "@groot/core/notification/webpush.crypto";
import type { BackendItemSummary, BackendName, VaultBackend } from "./api/vault/backends/types";
import type { OnePasswordConnector } from "./api/vault/backends/onepassword";
import type { MasterKeyCustody } from "./crypto/master-key-store";
import type { ExtractionState } from "./api/uploads/uploads.extraction";
import type { Server } from "node:http";
import type { DerivedKey } from "./crypto/secret-box";
import type { RoutinesHost } from "./api/routines/routines.fire";
import type { TasksHost } from "./api/tasks/tasks.work";
import type { ImageProcessor } from "@tiny-agents/agent";
import type { PinnedFetch } from "@tiny-agents/agent/node";
import type { ErrorReporter } from "@groot/core/errors";
import type { BackendStatus, CredentialSubmitted } from "../shared/api/vault";
import type { DictationEngine, DictationModelLoad } from "./api/dictation/dictation.engine";

export interface App {
  runtime: AgentRuntime | undefined;
  runtimeReady: boolean;
  browserSessions?: BrowserSessions;
  computerSessions?: ComputerSessions | null;
  connectionManager?: ConnectionManager;
  codeHub?: CodeHub;
  codeHarnesses?: HarnessInstance[];
  codePublisher?: (threadId: string) => Promise<{ url: string; draft: boolean } | undefined>;
  codeChanges?: CodeChanges;
  codeGitHub?: CodeGitHub;
  codeGitHubApp?: { key: string; auth: AppAuth };
  sideCaller?: SideCaller;
  pushSend?: PinnedFetch;
  mcpPrivateNetwork: boolean;
  codeSuggestions: Map<string, string | null>;
  reviewCheckouts: Map<string, Promise<CodeReviewRow>>;
  worktreeLenders: Set<WorktreeLender>;
  pullChangeListeners: Set<(pullId: string) => Promise<unknown>>;
  routinesHost?: RoutinesHost;
  tasksHost?: TasksHost;
  taskListeners: Set<() => void>;
  workerSignIns: Map<string, WorkerSignInAttempt>;
  workerViews: Map<string, Promise<string>>;
  sandboxConnections: Map<string, SandboxConnection>;
  sandboxHostKeys?: HostKeyStore;
  oidcSigningKey?: Promise<{ kid: string; privateJwk: JWK; publicJwk: JWK }>;
  claudeWorker?: ClaudeWorkerSlot;
  terminalService?: TerminalService;
  dictationEngine?: DictationEngine;
  dictationModel?: DictationModelLoad;
  ownerWaits: WaitTracker;
  botMessagingStores: WeakMap<AgentRuntime, BotMessagingStore>;
  assistants: AssistantsState;
  turnBudgets: WeakMap<object, TurnBudget>;
  botViewers: Map<string, number>;
  botChatListeners: Map<string, Set<(event: BotChatEvent) => void>>;
  chatPostListeners: Set<(conversation: string) => void>;
  openSseStreams: Set<SseStream<never>>;
  backgroundBotReleases: Set<Promise<void>>;
  liveAccess: Set<HeldLiveAccess>;
  vaultStepUps: Map<string, { userId: number; expiresAt: number }>;
  vaultAlertSink?: VaultAlertSink;
  vault: {
    backendStatus: Map<BackendName, { at: number; status: BackendStatus }>;
    appValues: Map<string, { at: number; value: string }>;
    candidates?: { at: number; items: (BackendItemSummary & { backend: BackendName })[] };
    onePasswordConnector?: OnePasswordConnector;
    masterKeyCustody?: MasterKeyCustody;
    backends?: {
      read: Map<BackendName, VaultBackend>;
      write: Map<BackendName, VaultBackend>;
    };
  };
  submittingRequests: Map<number, Promise<CredentialSubmitted>>;
  uploadExtraction: ExtractionState;
  derivedKeys: Map<string, DerivedKey>;
  upgradePatterns: WeakMap<Server, RegExp[]>;
  sandboxKeyFiles: Map<string, string>;
  imageProcessor?: Promise<ImageProcessor>;
  errorReporter?: ErrorReporter;
  modelRuntime?: Pick<AgentRuntime, "applyModelConfig">;
  modelListeners: Set<() => void>;
  providerKinds?: readonly ProviderKindOwner[];
  updatesChannel?: SupervisorChannel;
  updateStatus: UpdateStatus | null;
  updatesUnlisten: () => void;
  webPush: {
    keys?: VapidKeys;
    activeDevices: number;
  };
}

function emptyApp(): App {
  return {
    runtime: undefined,
    runtimeReady: false,
    mcpPrivateNetwork: env.NODE_ENV !== "production",
    codeSuggestions: new Map(),
    reviewCheckouts: new Map(),
    worktreeLenders: new Set(),
    pullChangeListeners: new Set(),
    taskListeners: new Set(),
    workerSignIns: new Map(),
    workerViews: new Map(),
    sandboxConnections: new Map(),
    ownerWaits: new WaitTracker(),
    botMessagingStores: new WeakMap(),
    assistants: { running: new Map(), configured: new Map(), waiting: new Map() },
    turnBudgets: new WeakMap(),
    botViewers: new Map(),
    botChatListeners: new Map(),
    chatPostListeners: new Set(),
    openSseStreams: new Set(),
    backgroundBotReleases: new Set(),
    liveAccess: new Set(),
    vaultStepUps: new Map(),
    vault: { backendStatus: new Map(), appValues: new Map() },
    submittingRequests: new Map(),
    uploadExtraction: {
      queue: [],
      jobs: new Map(),
      cancelled: new Set(),
      active: 0,
      idle: Promise.resolve(),
      cache: new Map(),
    },
    derivedKeys: new Map(),
    upgradePatterns: new WeakMap(),
    sandboxKeyFiles: new Map(),
    modelListeners: new Set(),
    updateStatus: null,
    updatesUnlisten: () => {},
    webPush: { activeDevices: 0 },
  };
}

const current: App = emptyApp();

export function app(): App {
  return current;
}

export function installAppForTests(services: Partial<App>): void {
  Object.assign(current, services);
}

export function resetAppForTests(): void {
  current.updatesUnlisten?.();
  for (const key of Object.keys(current) as (keyof App)[]) delete current[key];
  Object.assign(current, emptyApp());
}
