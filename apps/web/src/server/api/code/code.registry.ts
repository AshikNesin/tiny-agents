import { logger } from "@groot/core/logger";
import {
  ApprovalNotPendingError,
  codingSelection,
  ForkPointNotFoundError,
  InvalidAnswersError,
  ModelUnavailableError,
  QuestionNotPendingError,
  type AgentRuntime,
  type BotAgentConfig,
} from "@tiny-agents/agent";
import {
  createPiHarness,
  createWorkerHarness,
  HarnessError,
  type HarnessHost,
  type HarnessInstance,
  type PiPort,
  type PiThreadConfig,
} from "@tiny-agents/code/server";
import type { ModelOption } from "@tiny-agents/code/contracts";
import { appEnv, type AppEnv } from "../../env";
import { modelSeesImages, TOOLS_TOOLKIT, VISION_TOOLKIT } from "../bots/bot-toolkits";
import { resolveAttachments } from "../uploads/uploads.attach";
import { createUpload, originalBytes } from "../uploads/uploads.service";
import { ownerToolPermissions } from "../bots/tool-permissions";
import { agentRuntimeReady, getAgentRuntime } from "../bots/bots.runtime";
import { sandboxConnection } from "../sandbox/sandbox-host";
import type { SandboxConnection } from "@tiny-agents/sandbox";
import { threadIndex } from "./code.store";
import { codeToolChoices, nativeSkills, sharedConnectionToolkits } from "./code.tools";
import { pluginCodeHarnesses, pluginCodeWorkers, type CodeHarnessInput } from "../../plugins";
import { workerSetting } from "../options/worker-settings";
import { reachedSkills } from "../bots/bot-reach";

const SKILLS_TOOLKIT = "skills";
const ATTACHMENTS_TOOLKIT = "attachments";
const UPLOAD_ID = /^[a-f0-9]{24}$/;

function harnessHost(): HarnessHost {
  return {
    logger: {
      info: (message, fields) => logger.info(fields ?? {}, message),
      warn: (message, fields) => logger.warn(fields ?? {}, message),
      error: (message, fields) => logger.error(fields ?? {}, message),
    },
    index: threadIndex,
    now: () => new Date(),
  };
}

export interface RegistryOptions {
  env?: AppEnv;
  host?: HarnessHost;
  extra?: HarnessInstance[];
}

function nativeModels(runtime: AgentRuntime): ModelOption[] {
  const { catalog } = runtime;
  const start = catalog.forRole("code_default")?.id;
  return catalog
    .list({ type: "chat", enabledOnly: true })
    .filter((model) => model.engine === "pi" && model.available)
    .map((model) => ({
      id: model.id,
      label: model.name,
      ...(model.id === start ? { isDefault: true } : {}),
      contextWindow: model.contextWindow,
      supportsReasoning: model.reasoning,
      supportsImages: model.vision,
    }))
    .sort((a, b) => Number(b.isDefault ?? false) - Number(a.isDefault ?? false));
}

async function nativeConfig(
  config: PiThreadConfig,
  catalog: AgentRuntime["catalog"],
): Promise<BotAgentConfig> {
  const [shared, skills, owner] = await Promise.all([
    sharedConnectionToolkits(),
    reachedSkills("code-thread"),
    ownerToolPermissions(),
  ]);
  const coding = codingSelection(config.permissionMode);
  const seesImages = modelSeesImages(catalog, config.modelId);
  return {
    systemPrompt: "",
    modelId: config.modelId,
    cwd: config.cwd,
    capabilities: {
      enabled: [
        ...coding.enabled,
        ATTACHMENTS_TOOLKIT,
        ...(seesImages ? [] : [VISION_TOOLKIT]),
        ...(skills.length > 0 ? [SKILLS_TOOLKIT] : []),
        ...shared,
        ...(shared.length > 0 || skills.length > 0 ? [TOOLS_TOOLKIT] : []),
      ],
      permissions: { ...owner, ...coding.permissions, save_skill: "off" },
    },
  };
}

function asHarnessError(error: unknown): never {
  if (
    error instanceof ModelUnavailableError ||
    error instanceof ForkPointNotFoundError ||
    error instanceof InvalidAnswersError
  ) {
    throw new HarnessError(400, error.message);
  }
  if (error instanceof ApprovalNotPendingError || error instanceof QuestionNotPendingError) {
    throw new HarnessError(409, "That request is no longer waiting for an answer.");
  }
  throw error;
}

export function agentRuntimePort(
  runtime: () => AgentRuntime,
  sandbox: () => SandboxConnection | undefined,
): PiPort {
  return {
    models: () => nativeModels(runtime()),
    skills: (cwd) => nativeSkills(cwd, sandbox()),
    tools: () => codeToolChoices(),
    create: async (config) =>
      runtime()
        .createConversation(await nativeConfig(config, runtime().catalog))
        .catch(asHarnessError),
    configure: async (ref, config) =>
      runtime()
        .configure(ref, await nativeConfig(config, runtime().catalog))
        .catch(asHarnessError),
    async submit(ref, { attachments, ...input }) {
      if (!attachments) return runtime().submit(ref, input);
      const resolved = await resolveAttachments(
        { text: input.text, attachments: attachments.ids },
        modelSeesImages(runtime().catalog, attachments.modelId),
      );
      return runtime().submit(ref, {
        ...input,
        text: attachments.notesInText ? input.text : resolved.text,
        ...(resolved.images ? { images: resolved.images } : {}),
        ...(resolved.attachments ? { attachments: resolved.attachments } : {}),
      });
    },
    async upload(file, filename) {
      const stored = await createUpload({
        name: filename,
        mimeType: file.type || "application/octet-stream",
        bytes: Buffer.from(await file.arrayBuffer()),
        uploadedBy: null,
      });
      return { ref: stored.ref.uploadId };
    },
    async asset(ref) {
      if (!UPLOAD_ID.test(ref)) throw new HarnessError(404, "No such file.");
      const { bytes, ref: upload } = await originalBytes(ref);
      return new Response(new Uint8Array(bytes), {
        headers: {
          "content-type": upload.mimeType,
          "content-disposition": `inline; filename="${upload.name.replace(/["\\\r\n]/g, "_")}"`,
          "cache-control": "private, max-age=3600",
        },
      });
    },
    abort: (ref) => runtime().abort(ref),
    withdraw: (ref, requestId) => runtime().withdraw(ref, requestId),
    fork: (ref, atMessageId) => runtime().fork(ref, atMessageId).catch(asHarnessError),
    compact: (ref, instructions) => runtime().compact(ref, instructions),
    continueReply: (ref) => runtime().continueReply(ref),
    decideApproval: (ref, taskId, decision) =>
      runtime().decideApproval(ref, taskId, decision).catch(asHarnessError),
    answerQuestions: (ref, taskId, answers) =>
      runtime().answerQuestions(ref, taskId, answers).catch(asHarnessError),
    isBusy: (ref) => runtime().isBusy(ref),
    costUsd: async (ref) => (await runtime().usage(ref)).costUsd,
    read: (ref) => runtime().readChat(ref),
    watch: (ref, listener) => runtime().watchChat(ref, listener),
    onActivity: (listener) => runtime().onActivity(listener),
  };
}

export function nativeHarness({ env, host }: CodeHarnessInput): HarnessInstance | undefined {
  if (!agentRuntimeReady() || !sandboxConnection(env)) return undefined;
  return createPiHarness({
    host,
    port: agentRuntimePort(getAgentRuntime, () => sandboxConnection(env)),
  });
}

function workerHarnesses(env: AppEnv, host: HarnessHost): HarnessInstance[] {
  return pluginCodeWorkers(env).map((offer) =>
    createWorkerHarness({ worker: offer.create({ setting: workerSetting(offer, env) }), host }),
  );
}

export function buildHarnesses(options: RegistryOptions = {}): HarnessInstance[] {
  const env = options.env ?? appEnv();
  const host = options.host ?? harnessHost();
  return [
    ...pluginCodeHarnesses({ env, host }),
    ...workerHarnesses(env, host),
    ...(options.extra ?? []),
  ];
}
