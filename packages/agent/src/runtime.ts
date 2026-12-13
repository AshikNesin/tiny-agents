import type { Context } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels, type MutableModels } from "@earendil-works/pi-ai/models";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import {
  createRegistry,
  Harness,
  type Extension,
  MemoryStorage,
  type AgentChange,
  type ConversationId,
  type HarnessSettings,
  type Registry,
  type Report,
  type Storage,
} from "@earendil-works/pi-durable";
import { DEFAULT_IMAGE_LIMITS, type ImageProcessor } from "@earendil-works/pi-durable/tools";
import { createFitImagesExtension, fitImage } from "@earendil-works/pi-durable/images/fit";
import { createNodePhotonImages } from "@earendil-works/pi-durable/images/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import {
  ApprovalNotPendingError,
  recordDecision,
  recordYoloDecision,
  type ApprovalDecision,
} from "./approvals";
import {
  CredentialRequestNotPendingError,
  credentialRequestNotPending,
  readPendingRequest,
  settleRequest,
  type CredentialRequest,
  type CredentialRequestOutcome,
} from "./credentials";
import {
  capabilityInfo,
  type Capability,
  type CapabilityInfo,
  type CapabilitySelection,
  type TrustedClass,
} from "./capabilities";
import { createToolsCapability } from "./tools-primitive";
import { withContextCeiling } from "./context-ceiling";
import { createContextTrimExtension } from "./context-trim";
import { createCompactionGuardExtension } from "./compaction-guard";
import { acquireStoreLock, type StoreLock } from "./lock";
import {
  buildProviders,
  createModelCatalog,
  EMPTY_MODEL_CONFIG,
  type CredentialResolver,
  type ModelCatalog,
  type ModelConfig,
  type ModelUnavailableReason,
  type TestResult,
} from "@tiny-agents/models";
import { gateExtension, PiEngine } from "./engines/pi";
import { ConversationStore } from "./conversation-store";
import type {
  AgentEngine,
  CompiledConversation,
  EngineHost,
  EnginePost,
  EngineSubmission,
  HarnessEngine,
  HarnessPlugin,
} from "./engine";
import { ToolGate } from "./gate";
import { harnessStore, harnessTools, type HarnessToolSurface } from "./harness-host";
import { createPluginHooksExtension, receiveMessage, type AgentHooks } from "./agent-hooks";
import { compilePolicy } from "./policy";
import {
  createQuestionsCapability,
  QuestionNotPendingError,
  recordAnswers,
} from "./toolkits/questions";
import { finishedReplyOf } from "./replies";
import { lastMessageOf, pageBefore, type ToolImage } from "./transcript";
import type {
  ActivityChange,
  BotAgentConfig,
  ChatEvent,
  ChatPage,
  ChatState,
  ChatSubscription,
  ConversationRef,
  FinishedReply,
  LastMessage,
  OwnerAnswer,
  WaitEvent,
  WithdrawOutcome,
} from "./types";
import { notifyEach, restoreParkedWaits, WaitTracker, type WaitTransition } from "./waiting";
import type { Reviewer } from "./reviewer";
import { GrantsDoc } from "./vault";
import type { ConversationTrace, ConversationUsage } from "./trace";

export { ApprovalNotPendingError, CredentialRequestNotPendingError, QuestionNotPendingError };

const ctx: Context = BACKGROUND_CONTEXT;

export class ModelUnavailableError extends Error {
  constructor(
    readonly modelId: string,
    readonly reason: ModelUnavailableReason,
  ) {
    super(
      reason === "missing"
        ? `Model "${modelId}" is not set up. Pick another in the bot's settings.`
        : `Model "${modelId}" can't run right now (${reason}). Check Settings → Models.`,
    );
    this.name = "ModelUnavailableError";
  }
}

export class ForkPointNotFoundError extends Error {
  constructor(
    readonly conversation: ConversationRef,
    readonly messageId: string,
  ) {
    super(`Conversation ${conversation} has no message ${messageId} to fork at`);
    this.name = "ForkPointNotFoundError";
  }
}

const noCredentials: CredentialResolver = { resolve: async () => undefined };

export interface AgentRuntimeOptions {
  storePath: string;
  modelConfig?: ModelConfig;
  credentials?: CredentialResolver;
  models?: MutableModels;
  lockWaitMs?: number;
  settings?: HarnessSettings;
  capabilities?: readonly Capability[];
  approvalTracker?: WaitTracker;
  reviewer?: Reviewer;
  ownerUserId?: () => Promise<number | undefined>;
  isOwnerTurn: (conversation: number) => Promise<boolean>;
  extensions?: readonly Extension[];
  hooks?: () => readonly AgentHooks[];
  onReport?: (error: unknown) => void;
  onFatal?: (error: unknown) => void;
  harnesses?: readonly HarnessPlugin[];
  images?: ImageProcessor;
}

function openHarnesses(
  plugins: readonly HarnessPlugin[],
  host: EngineHost,
): ReadonlyMap<string, HarnessEngine> {
  const opened = new Map<string, HarnessEngine>();
  for (const plugin of plugins) {
    if (plugin.kind === "pi" || opened.has(plugin.kind)) {
      throw new Error(`Two harnesses run "${plugin.kind}" models. Install one harness per kind.`);
    }
    opened.set(plugin.kind, plugin.open(host));
  }
  return opened;
}

export class AgentRuntime {
  readonly #store: ConversationStore;
  readonly #pi: AgentEngine;
  readonly #harnesses: ReadonlyMap<string, HarnessEngine>;
  readonly #engines: readonly AgentEngine[];
  readonly #gate: ToolGate;
  readonly #tools: (selection: CapabilitySelection | undefined) => HarnessToolSurface;
  readonly #images: ImageProcessor;
  readonly #codemodeSandbox: CodemodeSandbox;
  readonly #models: MutableModels;
  #catalog: ModelCatalog;
  #credentials: CredentialResolver;
  #built = new Set<string>();
  readonly #lock: StoreLock | undefined;
  readonly #activityListeners = new Set<(change: ActivityChange) => void>();
  readonly #report: (error: unknown) => void;
  #hooks: () => readonly AgentHooks[] = () => [];
  readonly #registry: Registry;
  readonly #approvals: WaitTracker;
  readonly #questions: WaitTracker;
  readonly #capabilities = new Map<string, Capability>();
  #busy = new Set<ConversationRef>();
  #closed = false;
  #cancelStops: () => void = () => {};

  get models(): MutableModels {
    return this.#models;
  }

  get catalog(): ModelCatalog {
    return this.#catalog;
  }

  applyModelConfig(config: ModelConfig): void {
    const providers = buildProviders(config, this.#credentials);
    const next = new Set(providers.map((provider) => provider.id));
    for (const id of this.#built) {
      if (!next.has(id)) this.#models.deleteProvider(id);
    }
    for (const provider of providers) this.#models.setProvider(provider);
    this.#built = next;
    this.#catalog = createModelCatalog(config, this.#models, this.#harnessKinds());
  }

  probeHarness(modelId: string): Promise<TestResult> | undefined {
    const engine = this.#catalog.get(modelId)?.engine;
    return engine && engine !== "pi" ? this.#harnesses.get(engine)?.probe?.() : undefined;
  }

  #harnessKinds(): ReadonlySet<string> {
    return new Set(this.#harnesses.keys());
  }

  private constructor(
    harness: Harness,
    models: MutableModels,
    credentials: CredentialResolver,
    lock: StoreLock | undefined,
    registry: Registry,
    gate: ToolGate,
    approvals: WaitTracker,
    questions: WaitTracker,
    capabilities: readonly Capability[],
    images: ImageProcessor,
    codemodeSandbox: CodemodeSandbox,
    storePath: string | undefined,
    harnesses: readonly HarnessPlugin[],
    onReport?: (error: unknown) => void,
  ) {
    this.#store = new ConversationStore(harness, {
      onReplying: (ref) => this.#busyChanged(ref),
    });
    this.#gate = gate;
    this.#report = onReport ?? warnRuntimeFailure;
    this.#pi = new PiEngine(this.#store);
    this.#images = images;
    this.#codemodeSandbox = codemodeSandbox;
    this.#tools = harnessTools({
      gate,
      capabilities: () => this.#capabilities,
      userMessages: (ref) => this.#engineFor(ref).userMessages(ref),
      docs: harness,
    });
    const host: EngineHost = {
      store: harnessStore(harness),
      tools: this.#tools,
      turnEnded: (ref) => gate.abandon(ref),
      storePath,
      catalog: () => this.#catalog,
      submitToPi: async (ref, input) => {
        await this.#pi.submit(ref, input);
      },
      busyChanged: (ref) => this.#busyChanged(ref),
      report: (error) => this.#report(error),
    };
    this.#harnesses = openHarnesses(harnesses, host);
    this.#engines = [this.#pi, ...this.#harnesses.values()];
    this.#models = models;
    this.#credentials = credentials;
    this.#catalog = createModelCatalog(EMPTY_MODEL_CONFIG, models, this.#harnessKinds());
    this.#lock = lock;
    this.#registry = registry;
    this.#approvals = approvals;
    this.#questions = questions;
    for (const capability of capabilities) this.#capabilities.set(capability.id, capability);
    approvals.onChange((conversation) => this.#emitActivity(this.#activity(conversation)));
    questions.onChange((conversation) => this.#emitActivity(this.#activity(conversation)));
    questions.onTransition((transition) => {
      if (transition.change === "added") {
        void this.#dismissIfOwnerWrote(transition).catch((error: unknown) => onReport?.(error));
      }
    });
  }

  async #dismissIfOwnerWrote({ conversation, task }: WaitTransition): Promise<void> {
    const { queued } = await this.readChat(conversation);
    if (queued.length === 0) return;
    try {
      await this.answerQuestions(conversation, task, null);
    } catch (error) {
      if (!(error instanceof QuestionNotPendingError)) throw error;
    }
  }

  static async open(options: AgentRuntimeOptions): Promise<AgentRuntime> {
    const inMemory = options.storePath === ":memory:";
    const lock = inMemory
      ? undefined
      : acquireStoreLock(options.storePath, { waitMs: options.lockWaitMs });
    let storage: Storage | undefined;
    let harness: Harness | undefined;
    let runtime: AgentRuntime | undefined;
    const report = options.onReport ?? warnRuntimeFailure;
    try {
      storage = inMemory ? new MemoryStorage() : await openNodeSqliteStorage(options.storePath);
      const models = options.models ?? createModels();
      const credentials = options.credentials ?? noCredentials;
      const initial = buildProviders(options.modelConfig ?? EMPTY_MODEL_CONFIG, credentials);
      for (const provider of initial) models.setProvider(provider);
      const registry = createRegistry();
      const approvals = options.approvalTracker ?? new WaitTracker();
      const questions = new WaitTracker("question");
      const codemodeSandbox = new CodemodeSandbox();
      const capabilities = [
        ...(options.capabilities ?? []),
        createQuestionsCapability(questions),
        createToolsCapability({
          sandbox: codemodeSandbox,
          describe: (id) => runtime?.capabilityInfo(id),
        }),
      ];
      const images = options.images ?? (await createNodePhotonImages());
      registry.install(createFitImagesExtension(images));
      registry.install(createContextTrimExtension());
      registry.install(createCompactionGuardExtension(report));
      registry.install(createPluginHooksExtension(options.hooks ?? (() => []), report));
      for (const extension of options.extensions ?? []) registry.install(extension);
      const stops = new Map<number, ReturnType<typeof setTimeout>>();
      let stopping = true;
      const gate = new ToolGate({
        approvals,
        isOwnerTurn: options.isOwnerTurn,
        stop: (conversation) => {
          if (!stopping || stops.has(conversation)) return;
          const timer = setTimeout(() => {
            stops.delete(conversation);
            runtime?.abort(conversation).catch(report);
          }, 0);
          stops.set(conversation, timer);
        },
        ...(options.reviewer ? { reviewer: options.reviewer } : {}),
        ...(options.ownerUserId ? { ownerUserId: options.ownerUserId } : {}),
        ...(options.hooks ? { toolHooks: options.hooks } : {}),
        report,
        store: {
          decide: (conversation, taskId, decision, grant) =>
            recordDecision(harness!, conversation, taskId, decision, grant, ctx),
          approveForYolo: (conversation, taskId) =>
            recordYoloDecision(harness!, conversation, taskId, ctx),
          grant: (conversation, grant) =>
            harness!.commit(async (tx) => {
              const grants = await tx.doc(GrantsDoc, conversation as ConversationId);
              if (!grants.grants.includes(grant)) grants.grants.push(grant);
            }, ctx),
        },
      });
      let pi: AgentEngine | undefined;
      const userMessages = async (id: number) => (pi ? pi.userMessages(id) : []);
      for (const capability of capabilities) {
        registry.install(gateExtension(capability, gate, userMessages));
      }
      harness = await Harness.open(
        storage,
        {
          models,
          registry,
          settings: {
            followUpMode: "all",
            ...options.settings,
            compaction: withContextCeiling(models, {
              enabled: true,
              ...options.settings?.compaction,
            }),
          },
          ...(options.onReport
            ? { onReport: (report: Report) => options.onReport?.(report.error) }
            : {}),
        },
        ctx,
      );
      const opened = new AgentRuntime(
        harness,
        models,
        credentials,
        lock,
        registry,
        gate,
        approvals,
        questions,
        capabilities,
        images,
        codemodeSandbox,
        inMemory ? undefined : options.storePath,
        options.harnesses ?? [],
        options.onReport,
      );
      if (options.hooks) opened.#hooks = options.hooks;
      opened.applyModelConfig(options.modelConfig ?? EMPTY_MODEL_CONFIG);
      runtime = opened;
      opened.#cancelStops = () => {
        stopping = false;
        for (const timer of stops.values()) clearTimeout(timer);
        stops.clear();
      };
      pi = opened.#pi;
      harness.closed.then((end) => {
        if (end.kind === "failed" && !opened.#closed) options.onFatal?.(end.error);
      });
      await opened.#store.start();
      for (const engine of opened.#engines) await engine.start();
      await restoreParkedWaits(harness, [approvals, questions], ctx);
      opened.#busy = new Set(opened.#store.replyingConversations());
      opened.#store.resume();
      return opened;
    } catch (error) {
      if (runtime) runtime.#closed = true;
      try {
        await (harness ? harness.close(ctx) : storage?.close(ctx));
      } catch (closeError) {
        report(
          new Error("Could not close the agent store after the runtime failed to open", {
            cause: closeError,
          }),
        );
      } finally {
        lock?.release();
      }
      throw error;
    }
  }

  #engineFor(ref: ConversationRef): AgentEngine {
    for (const engine of this.#harnesses.values()) if (engine.runs(ref)) return engine;
    return this.#pi;
  }

  async #configureEngines(ref: ConversationRef, compiled: CompiledConversation): Promise<void> {
    for (const engine of this.#engines) await engine.configure(ref, compiled);
  }

  #busyChanged(ref: ConversationRef): void {
    const was = this.#busy.has(ref);
    const now = this.#engines.some((engine) => engine.busy(ref));
    if (now) this.#busy.add(ref);
    else this.#busy.delete(ref);
    if (was !== now) this.#emitActivity(this.#activity(ref));
  }

  async createConversation(config: BotAgentConfig): Promise<ConversationRef> {
    const compiled = this.#compile(config);
    const ref = await this.#store.create(compiled);
    await this.#configureEngines(ref, compiled);
    return ref;
  }

  async configure(ref: ConversationRef, config: BotAgentConfig): Promise<void> {
    const compiled = this.#compile(config);
    await this.#store.configure(ref, compiled);
    await this.#configureEngines(ref, compiled);
  }

  async fork(ref: ConversationRef, atMessageId: string): Promise<ConversationRef> {
    const entry = /^e(\d+)$/.exec(atMessageId);
    const { messages } = await this.readChat(ref);
    if (!entry || !messages.some((message) => message.id === atMessageId)) {
      throw new ForkPointNotFoundError(ref, atMessageId);
    }
    return this.#store.fork(ref, Number(entry[1]));
  }

  compact(ref: ConversationRef, instructions?: string): Promise<void> {
    return this.#store.compact(ref, instructions);
  }

  continueReply(ref: ConversationRef): Promise<void> {
    return this.#store.continueReply(ref);
  }

  usedTokens(ref: ConversationRef): Promise<number> {
    return this.#store.usedTokens(ref);
  }

  usage(ref: ConversationRef): Promise<ConversationUsage> {
    return this.#store.usage(ref);
  }

  trace(ref: ConversationRef): Promise<ConversationTrace> {
    const readers = [...this.#harnesses.values()].flatMap((engine) =>
      engine.traceRecord ? [engine.traceRecord.bind(engine)] : [],
    );
    return this.#store.trace(ref, readers);
  }

  async yolo(ref: ConversationRef): Promise<boolean> {
    return (await this.#store.yolo(ref)).on;
  }

  async setYolo(
    ref: ConversationRef,
    on: boolean,
    by?: number,
    upTo?: TrustedClass,
  ): Promise<{ on: boolean; approved: number[] }> {
    await this.#store.setYolo(ref, on, by, upTo);
    const approved =
      on && upTo === undefined
        ? await this.#gate.approveWaiting(ref, by, () => this.#engineFor(ref).userMessages(ref))
        : [];
    return { on, approved };
  }

  #compile(config: BotAgentConfig): CompiledConversation {
    const route = this.#catalog.route(config.modelId);
    if (!route) {
      throw new ModelUnavailableError(
        config.modelId,
        this.#catalog.get(config.modelId)?.unavailableReason ?? "missing",
      );
    }
    const instructions = config.systemPrompt.trim() ? config.systemPrompt : null;
    const cwd = config.cwd === undefined ? {} : { cwd: config.cwd };
    if (route.engine !== "pi") {
      const harness = this.#harnesses.get(route.engine);
      if (!harness) throw new ModelUnavailableError(config.modelId, "no_harness");
      const compiled = harness.compile(config, route);
      const change: AgentChange = {
        model: { provider: compiled.standIn.providerId, modelId: compiled.standIn.upstreamId },
        instructions,
        ...cwd,
      };
      const engine = { kind: route.engine, config: compiled.config };
      if (!config.capabilities) return { change, permissions: { allow: [] }, engine };
      const policy = compilePolicy(
        this.#capabilities,
        config.capabilities,
        this.#registry.snapshot(),
      );
      return {
        change: {
          ...change,
          extensions: policy.extensions,
          tools: { remove: policy.remove },
          ...(policy.hideFromModel.length > 0
            ? { modelTools: { remove: policy.hideFromModel } }
            : {}),
        },
        permissions: policy.permissions,
        engine,
      };
    }
    const change: AgentChange = {
      model: { provider: route.providerId, modelId: route.upstreamId },
      instructions,
      ...cwd,
    };
    if (!config.capabilities) return { change };
    const policy = compilePolicy(
      this.#capabilities,
      config.capabilities,
      this.#registry.snapshot(),
    );
    return {
      change: {
        ...change,
        extensions: policy.extensions,
        tools: { remove: policy.remove },
        ...(policy.hideFromModel.length > 0
          ? { modelTools: { remove: policy.hideFromModel } }
          : {}),
      },
      permissions: policy.permissions,
    };
  }

  toolSurface(selection: CapabilitySelection | undefined): HarnessToolSurface {
    return this.#tools(selection);
  }

  listCapabilities(): CapabilityInfo[] {
    return [...this.#capabilities.values()].map(capabilityInfo);
  }

  capabilityInfo(id: string): CapabilityInfo | undefined {
    const capability = this.#capabilities.get(id);
    return capability ? capabilityInfo(capability) : undefined;
  }

  installCapability(capability: Capability): void {
    this.#capabilities.set(capability.id, capability);
    this.#registry.install(
      gateExtension(capability, this.#gate, (id) => this.#pi.userMessages(id)),
    );
  }

  uninstallCapability(id: string): void {
    const extension = this.#registry.snapshot().extension(id);
    this.#capabilities.delete(id);
    if (extension) this.#registry.uninstall(extension);
  }

  pendingApprovals(ref: ConversationRef): number {
    return this.#gate.waiting(ref);
  }

  attachmentIds(ref: ConversationRef): Promise<string[]> {
    return this.#store.attachmentIds(ref);
  }

  toolImage(ref: ConversationRef, callId: string): Promise<ToolImage | undefined> {
    return this.#store.toolImage(ref, callId);
  }

  async decideApproval(
    ref: ConversationRef,
    taskId: number,
    decision: ApprovalDecision,
    options: { grant?: boolean } = {},
  ): Promise<void> {
    await this.#gate.decide(ref, taskId, decision, options);
  }

  async credentialRequest(
    taskId: number,
  ): Promise<{ conversation: ConversationRef; request: CredentialRequest; expiresAt: number }> {
    try {
      return await this.#store.harness.commit((tx) => readPendingRequest(tx, taskId), ctx);
    } catch (error) {
      credentialRequestNotPending(error, taskId);
    }
  }

  async settleCredentialRequest(taskId: number, outcome: CredentialRequestOutcome): Promise<void> {
    await settleRequest(this.#store.harness, taskId, outcome, ctx);
  }

  pendingQuestions(ref: ConversationRef): number {
    return this.#questions.count(ref);
  }

  async answerQuestions(
    ref: ConversationRef,
    taskId: number,
    answers: OwnerAnswer[] | null,
    options: { answeredBy?: string } = {},
  ): Promise<void> {
    await recordAnswers(this.#store.harness, ref, taskId, answers, options.answeredBy, ctx);
  }

  async dismissQuestions(ref: ConversationRef): Promise<void> {
    for (const taskId of this.#questions.tasks(ref)) {
      try {
        await this.answerQuestions(ref, taskId, null);
      } catch (error) {
        if (!(error instanceof QuestionNotPendingError)) throw error;
      }
    }
  }

  async submit(ref: ConversationRef, input: EngineSubmission): Promise<void> {
    const text = await receiveMessage(this.#hooks(), {
      conversationId: ref,
      text: input.text,
      ...(input.peer ? { peer: input.peer } : {}),
      ...(input.author ? { author: input.author } : {}),
    });
    const fitted = await this.#fitImages(text === input.text ? input : { ...input, text });
    const engine = this.#engineFor(ref);
    if ((await engine.submit(ref, fitted)) === "accepted") return;
    await this.#pi.submit(ref, fitted);
  }

  async post(ref: ConversationRef, input: EnginePost): Promise<void> {
    const engine = this.#engineFor(ref);
    if (!engine.post) {
      throw new Error(`Conversation ${ref} runs on a harness that cannot take posted messages.`);
    }
    await engine.post(ref, input);
  }

  async #fitImages(input: EngineSubmission): Promise<EngineSubmission> {
    if (!input.images?.length) return input;
    const images: { data: string; mimeType: string }[] = [];
    const omitted: string[] = [];
    for (const image of input.images) {
      const bytes = new Uint8Array(Buffer.from(image.data, "base64"));
      const fitted = await fitImage(bytes, image.mimeType, DEFAULT_IMAGE_LIMITS, this.#images);
      if (fitted.kind === "fitted") {
        images.push({ data: fitted.image.data, mimeType: fitted.image.mimeType });
      } else {
        omitted.push(fitted.note);
      }
    }
    const text = [input.text, ...omitted].filter(Boolean).join("\n\n");
    return { ...input, images, ...(text ? { text } : {}) };
  }

  async abort(ref: ConversationRef): Promise<void> {
    await this.#engineFor(ref).abort(ref);
  }

  withdraw(ref: ConversationRef, requestId: string): Promise<WithdrawOutcome> {
    return this.#engineFor(ref).withdraw(ref, requestId);
  }

  isBusy(ref: ConversationRef): boolean {
    return this.#busy.has(ref);
  }

  busyConversations(): ConversationRef[] {
    return [...this.#busy];
  }

  async lastMessage(ref: ConversationRef): Promise<LastMessage | undefined> {
    return lastMessageOf((await this.readChat(ref)).messages);
  }

  async finishedReplies(ref: ConversationRef): Promise<FinishedReply[]> {
    const state = await this.readChat(ref);
    if (state.busy) return [];
    return state.messages.flatMap((message) => finishedReplyOf(message) ?? []);
  }

  readChat(ref: ConversationRef): Promise<ChatState> {
    return this.#engineFor(ref).read(ref);
  }

  async readChatPage(
    ref: ConversationRef,
    { before, limit }: { before: string; limit: number },
  ): Promise<ChatPage | undefined> {
    return pageBefore((await this.readChat(ref)).messages, before, limit);
  }

  watchChat(
    ref: ConversationRef,
    listener: (events: ChatEvent[]) => void | Promise<void>,
    options: { window?: number } = {},
  ): Promise<ChatSubscription> {
    return this.#engineFor(ref).watch(ref, listener, options);
  }

  onActivity(listener: (change: ActivityChange) => void): () => void {
    this.#activityListeners.add(listener);
    return () => this.#activityListeners.delete(listener);
  }

  onWait(listener: (event: WaitEvent) => void): () => void {
    const offApprovals = this.#approvals.onTransition((t) => listener({ kind: "approval", ...t }));
    const offQuestions = this.#questions.onTransition((t) => listener({ kind: "question", ...t }));
    return () => {
      offApprovals();
      offQuestions();
    };
  }

  #activity(ref: ConversationRef): ActivityChange {
    return {
      conversation: ref,
      busy: this.#busy.has(ref),
      approvals: this.#approvals.count(ref),
      questions: this.#questions.count(ref),
    };
  }

  #emitActivity(change: ActivityChange): void {
    notifyEach(this.#activityListeners, this.#report, change);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#cancelStops();
    await Promise.allSettled(this.#engines.map((engine) => engine.close()));
    await this.#codemodeSandbox.close().catch(this.#report);
    try {
      await this.#store.close();
    } finally {
      this.#lock?.release();
    }
  }
}

function warnRuntimeFailure(error: unknown): void {
  console.warn("Agent runtime:", error);
}
