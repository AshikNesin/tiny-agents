import {
  AgentRuntime,
  createAttachmentsToolkit,
  createBotBuilderCapability,
  createBotsToolkit,
  createClassifier,
  createReviewer,
  createSelfImproveCapability,
  createTodayCapability,
  createTranscriber,
  createVaultToolkit,
  createVisionToolkit,
  secretRedactor,
  type BotMessagingStore,
  type Capability,
  type Reviewer,
} from "@tiny-agents/agent";
import type { ModelConfig } from "@tiny-agents/models";
import { logger, setScrubber } from "@groot/core/logger";
import { recordLlmCall } from "../traces/traces.calls";
import { createBotMessagingStore } from "./bots.messaging";
import { createScriptedModels } from "./bots.scripted-model";
import { createAttachmentStore, createVisionStore } from "../uploads/uploads.store";
import { createInstructionsStore } from "./self-improve.store";
import { createBotCreationStore } from "./bot-builder.store";
import { ownerUserId } from "../people/people.service";
import { isOwnerTurn } from "./bots.owner";
import { createVaultBroker } from "../vault/vault.broker";
import { sandboxConnection } from "../sandbox/sandbox-host";
import { missingToolkits } from "./bot-toolkits";
import { appEnv, type AppEnv } from "../../env";
import { option } from "../options/options";
import {
  bindModelRuntime,
  onModelsChanged,
  loadModelConfig,
  syncPluginModels,
  seedFauxModels,
  vaultCredentials,
} from "../models/models.config";
import { app } from "../../app-root";
import {
  pluginHarnesses,
  pluginHooks,
  pluginProviders,
  pluginToolsets,
  reinstallPluginToolsets,
} from "../../plugins";

type RuntimeOptions = Omit<Parameters<typeof AgentRuntime.open>[0], "isOwnerTurn">;
type RuntimeEnv = Readonly<Record<string, string | undefined>>;

export function todayCapability(env: AppEnv = appEnv()): Capability {
  return createTodayCapability({ timeZone: option("timeZone", env) ?? env.TZ });
}

function attachmentsCapability(env: AppEnv): Capability {
  return createAttachmentsToolkit(
    createAttachmentStore({ attachmentIds: (id) => getAgentRuntime().attachmentIds(id) }),
    { sandbox: sandboxConnection(env) },
  );
}

function builtinCapabilities(env: AppEnv, config: ModelConfig): Capability[] {
  setScrubber((text) => secretRedactor.scrub(text));
  const vault = createVaultBroker(getAgentRuntime);
  return [
    createSelfImproveCapability(createInstructionsStore()),
    createBotBuilderCapability(createBotCreationStore()),
    createVaultToolkit({ broker: vault }),
    todayCapability(env),
    attachmentsCapability(env),
    ...pluginToolsets({ env, config }),
  ];
}

export async function reinstallOptionCapabilities(): Promise<void> {
  const runtime = app().runtime;
  if (!runtime) return;
  const env = appEnv();
  for (const capability of [todayCapability(env), attachmentsCapability(env)]) {
    runtime.uninstallCapability(capability.id);
    runtime.installCapability(capability);
  }
  reinstallPluginToolsets(runtime, { env, config: await loadModelConfig() });
}

function toolsetsFollowModels(): void {
  reinstallOptionCapabilities().catch((error: unknown) =>
    logger.warn({ error }, "Rebuilding toolsets after a model change failed"),
  );
}

export function botsCapability(rt: AgentRuntime): Capability {
  return createBotsToolkit(botMessagingStore(rt));
}

function visionCapability(rt: AgentRuntime): Capability {
  return createVisionToolkit(
    createVisionStore(rt),
    createTranscriber({ catalog: () => rt.catalog, models: rt.models }),
  );
}

function botMessagingStore(rt: AgentRuntime): BotMessagingStore {
  const messagingStores = app().botMessagingStores;
  let store = messagingStores.get(rt);
  if (!store) {
    store = createBotMessagingStore(rt);
    messagingStores.set(rt, store);
  }
  return store;
}

export function getAgentRuntime(): AgentRuntime {
  const runtime = app().runtime;
  if (!runtime) {
    throw new Error("AgentRuntime is not open (server boot incomplete or test fake missing)");
  }
  return runtime;
}

export function agentRuntimeReady(): boolean {
  return app().runtimeReady;
}

function autoReviewer(runtime: () => AgentRuntime | undefined): Reviewer {
  const classifier = createClassifier({
    catalog: () => runtime()!.catalog,
    models: { classify: (...args) => tracedClassify(runtime()!, ...args) },
  });
  return createReviewer(classifier, {
    onReview: ({ tool, verdict, durationMs }) =>
      verdict.error
        ? logger.warn({ tool, ...verdict, durationMs }, "Auto-review failed; asking the owner")
        : logger.info({ tool, ...verdict, durationMs }, "Auto-review"),
  });
}

async function tracedClassify(
  runtime: AgentRuntime,
  ...args: Parameters<AgentRuntime["models"]["classify"]>
): ReturnType<AgentRuntime["models"]["classify"]> {
  const [model] = args;
  const startedAt = performance.now();
  const base = { purpose: "Auto-review", provider: model.provider, model: model.id };
  try {
    const result = await runtime.models.classify(...args);
    await recordLlmCall({
      ...base,
      usage: result.usage,
      durationMs: performance.now() - startedAt,
      outcome:
        result.stopReason === "stop" ? "ok" : result.stopReason === "aborted" ? "aborted" : "error",
      error: result.errorMessage,
    });
    return result;
  } catch (error) {
    await recordLlmCall({
      ...base,
      durationMs: performance.now() - startedAt,
      outcome: "error",
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

type OpenOptions = Pick<RuntimeOptions, "storePath" | "onFatal" | "onReport" | "hooks"> & {
  env: RuntimeEnv;
  models: "live" | "scripted";
};

export async function openAgentRuntime(options: OpenOptions): Promise<AgentRuntime> {
  const { env, models, hooks, ...handlers } = options;
  const appVars = appEnv(env);
  const scripted = models === "scripted";
  if (scripted) await seedFauxModels();
  await syncPluginModels(pluginProviders());
  const modelConfig = await loadModelConfig();
  let opened: AgentRuntime | undefined;
  const instance = await AgentRuntime.open({
    ...handlers,
    ...(scripted
      ? {
          models: await createScriptedModels(appVars),
          lockWaitMs: 5_000,
          settings: { retry: { enabled: false } },
        }
      : { reviewer: autoReviewer(() => opened), ownerUserId }),
    modelConfig,
    credentials: vaultCredentials,
    approvalTracker: app().ownerWaits,
    isOwnerTurn: (conversation) => isOwnerTurn(conversation, () => opened!),
    capabilities: builtinCapabilities(appVars, modelConfig),
    hooks: hooks ?? (() => pluginHooks()),
    harnesses: pluginHarnesses({ env: appVars, config: modelConfig }),
  });
  opened = instance;
  return finishOpen(instance);
}

function finishOpen(instance: AgentRuntime): AgentRuntime {
  for (const provider of pluginProviders()) instance.models.setProvider(provider);
  instance.installCapability(botsCapability(instance));
  instance.installCapability(visionCapability(instance));
  bindModelRuntime(instance);
  onModelsChanged(toolsetsFollowModels);
  const missing = missingToolkits(instance.listCapabilities().map((c) => c.id));
  if (missing.length > 0) {
    logger.warn({ missing }, "Bots select toolkits the runtime has not installed");
  }
  app().runtime = instance;
  app().runtimeReady = true;
  return instance;
}

export async function closeAgentRuntime(): Promise<void> {
  const root = app();
  root.runtimeReady = false;
  bindModelRuntime(undefined);
  const instance = root.runtime;
  root.runtime = undefined;
  await instance?.close();
}
