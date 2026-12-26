import type { RunningOwnerPlugin } from "./api/owner-plugins/owner-plugins.load";
import type { AppPlugin, ReplacedRouters, StartedPlugins } from "./plugins";
import type { OwnerPluginHost } from "./api/owner-plugins/owner-plugins.service";
import type { JWK } from "jose";
import { env } from "@groot/core/env";
import { WaitTracker, type AgentRuntime, type BotMessagingStore } from "@tiny-agents/agent";
import type { AssistantsState } from "../core-plugins/assistants/server/public";
import type { BrowserSessions } from "@tiny-agents/sandbox/browser";
import type { HostKeyStore, SandboxConnection } from "@tiny-agents/sandbox";
import type { TerminalService } from "@tiny-agents/sandbox/terminal";
import type { ComputerSessions } from "@tiny-agents/sandbox/computer";
import { emptyOwnChromeState, type OwnChromeState } from "../core-plugins/own-chrome/server/public";
import type { UpdateStatus } from "../shared/local-updates";
import type { TurnBudget } from "./api/bots/bots.messaging";
import { type BotChatEvent } from "./api/bots/bots.events";
import type { SseStream } from "./api/streams/streams.sse";
import type { SideCaller } from "./api/bots/side-call";
import type { T3Code } from "@tiny-agents/t3code";
import type { T3CodeHealth } from "../core-plugins/t3code/server/public";
import type { SignInAttempt } from "../core-plugins/t3code/server/public";
import type { SandboxWorker } from "../core-plugins/t3code/server/public";
import type { ConnectionManager } from "../core-plugins/connections/server/public";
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
import type { RoutinesHost } from "../core-plugins/routines/server/public";
import type { TasksHost } from "../core-plugins/tasks/server/public";
import type { ImageProcessor } from "@tiny-agents/agent";
import type { PinnedFetch } from "@tiny-agents/agent/node";
import type { ErrorReporter } from "@groot/core/errors";
import type { BackendStatus, CredentialSubmitted } from "../shared/api/vault";
import type { DictationEngine, DictationModelLoad } from "../core-plugins/dictation/server/public";
import type { LogExport } from "./api/observability/log-export";
import type { SelfHealLoop } from "../core-plugins/self-heal/server/public";
import type { PluginChange, RoutineHealth } from "./api/plugin-events";

export interface App {
  runtime: AgentRuntime | undefined;
  runtimeReady: boolean;
  browserSessions?: BrowserSessions;
  computerSessions?: ComputerSessions | null;
  connectionManager?: ConnectionManager;
  sideCaller?: SideCaller;
  pushSend?: PinnedFetch;
  mcpPrivateNetwork: boolean;
  routinesHost?: RoutinesHost;
  tasksHost?: TasksHost;
  t3code: {
    client?: T3Code;
    fetch?: typeof fetch;
    health?: T3CodeHealth;
    signIns: Map<string, SignInAttempt>;
    renewing?: Promise<boolean>;
    warnedExpiry?: number;
    sandbox?: SandboxWorker;
  };
  sandboxConnections: Map<string, SandboxConnection>;
  sandboxHostKeys?: HostKeyStore;
  oidcSigningKey?: Promise<{ kid: string; privateJwk: JWK; publicJwk: JWK }>;
  terminalService?: TerminalService;
  dictationEngine?: DictationEngine;
  dictationModel?: DictationModelLoad;
  ownerWaits: WaitTracker;
  botMessagingStores: WeakMap<AgentRuntime, BotMessagingStore>;
  assistants: AssistantsState;
  ownChrome: OwnChromeState;
  turnBudgets: WeakMap<object, TurnBudget>;
  botViewers: Map<string, number>;
  toolIntents: Map<string, Promise<string | null>>;
  botChatListeners: Map<string, Set<(event: BotChatEvent) => void>>;
  chatPostListeners: Set<(conversation: string) => void>;
  pluginChangeListeners: Set<(change: PluginChange) => void>;
  ownerPlugins: Map<string, RunningOwnerPlugin>;
  builtInReplacements: Map<string, AppPlugin>;
  replacedRouters: WeakMap<AppPlugin, ReplacedRouters>;
  startedPlugins?: StartedPlugins;
  ownerPluginCompiles: Promise<void>;
  ownerPluginToolsGiven: { runtime: AgentRuntime; key: string } | undefined;
  ownerPluginHost?: OwnerPluginHost;
  routineHealthListeners: Set<(health: RoutineHealth) => Promise<void>>;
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
  logExport?: LogExport;
  selfHeal?: SelfHealLoop;
  modelRuntime?: Pick<AgentRuntime, "applyModelConfig">;
  modelListeners: Set<() => void>;
  pluginState: Map<string, unknown>;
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
    t3code: { signIns: new Map() },
    sandboxConnections: new Map(),
    ownerWaits: new WaitTracker(),
    botMessagingStores: new WeakMap(),
    assistants: { running: new Map(), configured: new Map(), waiting: new Map() },
    ownChrome: emptyOwnChromeState(),
    turnBudgets: new WeakMap(),
    botViewers: new Map(),
    toolIntents: new Map(),
    botChatListeners: new Map(),
    chatPostListeners: new Set(),
    pluginChangeListeners: new Set(),
    ownerPlugins: new Map(),
    builtInReplacements: new Map(),
    replacedRouters: new WeakMap(),
    ownerPluginCompiles: Promise.resolve(),
    ownerPluginToolsGiven: undefined,
    routineHealthListeners: new Set(),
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
    pluginState: new Map(),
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
