import type { Context } from "@earendil-works/chord/context";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import {
  defineDoc,
  type ConversationId,
  type DocumentReader,
  type Tx,
  type Harness,
  type JsonObject,
  type SessionDocToken,
  type TaskId,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { gateHooksOf } from "./approvals";
import {
  effectivePermission,
  hiddenWhere,
  type Capability,
  type CapabilitySelection,
  type ToolPermission,
} from "./capabilities";
import { loadHistory } from "./conversation-store";
import { toJson } from "./durable-json";
import {
  actionClassOfRegistration,
  classified,
  ownerOnlyOf,
  ranToResult,
  type ToolGate,
} from "./gate";
import { PI_ONLY_TOOL_NAMES } from "./tools-primitive";
import type { GateUserMessage } from "./policy";
import { secretRedactor } from "./redact";
import { finishedToolRow, liveToolRow, type ToolCallRow } from "./tool-call-row";
import type { ConversationRef } from "./types";
import { errorText } from "./tool-text";

const ctx: Context = BACKGROUND_CONTEXT;

export interface HarnessEntry {
  readonly kind: string;
  readonly data?: unknown;
}

let tokenOf: <T extends JsonObject>(state: HarnessState<T>) => SessionDocToken<T>;

export class HarnessState<T extends JsonObject> {
  readonly #token: SessionDocToken<T>;

  static {
    tokenOf = (state) => state.#token;
  }

  constructor(
    readonly kind: string,
    initial: () => T,
  ) {
    this.#token = defineDoc<T>({
      kind,
      version: 1,
      scope: "session",
      initial,
      checkpointWhen: () => false,
    });
  }
}

export function harnessState<T extends JsonObject>(
  kind: string,
  initial: () => T,
): HarnessState<T> {
  return new HarnessState(kind, initial);
}

function draftOf<T extends JsonObject>(tx: Pick<Tx, "doc">, state: HarnessState<T>) {
  return tx.doc(tokenOf(state));
}

export interface HarnessTx {
  recent(ref: ConversationRef, limit: number): Promise<readonly HarnessEntry[]>;
  exists(ref: ConversationRef): Promise<boolean>;
  append(ref: ConversationRef, entry: HarnessEntry): Promise<HarnessEntry>;
  state<T extends JsonObject>(state: HarnessState<T>): ReturnType<typeof draftOf<T>>;
}

export interface HarnessStore {
  history(ref: ConversationRef): Promise<readonly HarnessEntry[]>;
  snapshot<T extends JsonObject>(state: HarnessState<T>): Promise<T | undefined>;
  transact<T>(change: (tx: HarnessTx) => Promise<T>): Promise<T>;
}

export function harnessStore(harness: Harness): HarnessStore {
  return {
    async history(ref) {
      const conversation = await harness.conversation(ref as ConversationId, ctx);
      return conversation ? loadHistory(conversation) : [];
    },
    snapshot: (state) => harness.snapshot(tokenOf(state), ctx),
    transact(change) {
      return harness.commit(
        (tx) =>
          change({
            recent: async (ref, limit) =>
              (
                await tx.scanEntries(
                  { conversationId: ref as ConversationId, order: "descending" },
                  limit,
                )
              ).items,
            exists: async (ref) => (await tx.conversation(ref as ConversationId)) !== undefined,
            append: (ref, entry) =>
              tx.appendEntry(ref as ConversationId, { kind: entry.kind, data: toJson(entry.data) }),
            state: (state) => draftOf(tx, state),
          }),
        ctx,
      );
    },
  };
}

export interface HarnessToolSpec {
  name: string;
  description: string;
  inputSchema: { type: "object"; [key: string]: unknown };
  readOnly: boolean;
  ownerOnly: boolean;
  chatOnly: boolean;
}

export interface HarnessToolCall {
  ref: ConversationRef;
  turn: string;
  name: string;
  args: Record<string, unknown>;
  system: string;
}

export interface HarnessToolResult {
  content: string;
  isError?: boolean;
  row: ToolCallRow;
}

export interface HarnessToolSurface {
  tools: HarnessToolSpec[];
  permissions: Record<string, ToolPermission>;
  run(call: HarnessToolCall, progress: (row: ToolCallRow) => void): Promise<HarnessToolResult>;
}

const TASK_ID_BASE = 2_000_000_000;

export interface HarnessToolsDeps {
  gate: ToolGate;
  capabilities(): ReadonlyMap<string, Capability>;
  userMessages(ref: ConversationRef): Promise<readonly GateUserMessage[]>;
  docs: Pick<DocumentReader, "snapshot">;
}

export function harnessTools(
  deps: HarnessToolsDeps,
): (selection: CapabilitySelection | undefined) => HarnessToolSurface {
  const tasks = new Map<ConversationRef, number>();
  const nextTask = (ref: ConversationRef) => {
    const next = (tasks.get(ref) ?? TASK_ID_BASE) + 1;
    tasks.set(ref, next);
    return next;
  };
  return (selection) => {
    const { tools, permissions, runners } = toolSurface(deps.capabilities(), selection);
    return {
      tools,
      permissions,
      run: (call, progress) =>
        runTool(deps, runners, permissions, nextTask(call.ref), call, progress),
    };
  };
}

function toolSurface(
  catalog: ReadonlyMap<string, Capability>,
  selection: CapabilitySelection | undefined,
): Omit<HarnessToolSurface, "run"> & { runners: Map<string, ToolRegistration> } {
  const tools: HarnessToolSpec[] = [];
  const permissions: Record<string, ToolPermission> = {};
  const runners = new Map<string, ToolRegistration>();
  const enabled = selection ? new Set(selection.enabled) : undefined;
  for (const capability of catalog.values()) {
    if (enabled && !enabled.has(capability.id)) continue;
    const declared = capability.extension.tools ?? [];
    for (const info of capability.tools) {
      const permission: ToolPermission = selection
        ? effectivePermission(info, selection.permissions)
        : "ask";
      permissions[info.name] = permission;
      if (permission === "off") continue;
      if (hiddenWhere(info, selection)) continue;
      const registration = declared.find((tool) => tool.name === info.name);
      if (!registration) continue;
      if (PI_ONLY_TOOL_NAMES.has(registration.name)) continue;
      const parameters = registration.parameters as
        | { type?: string; properties?: Record<string, unknown>; required?: string[] }
        | undefined;
      tools.push({
        name: info.name,
        description: registration.description,
        inputSchema:
          parameters && parameters.type === "object"
            ? {
                type: "object",
                ...(parameters.properties ? { properties: parameters.properties } : {}),
                ...(parameters.required ? { required: parameters.required } : {}),
              }
            : { type: "object", additionalProperties: true },
        readOnly: info.readOnly === true,
        ownerOnly: ownerOnlyOf(registration),
        chatOnly: info.chatOnly === true,
      });
      runners.set(info.name, classified(registration, info));
    }
  }
  return { tools, permissions, runners };
}

async function runTool(
  deps: HarnessToolsDeps,
  runners: ReadonlyMap<string, ToolRegistration>,
  permissions: Record<string, ToolPermission>,
  taskId: number,
  call: HarnessToolCall,
  progress: (row: ToolCallRow) => void,
): Promise<HarnessToolResult> {
  const failed = (content: string): HarnessToolResult => ({
    content,
    isError: true,
    row: finishedToolRow({ output: content, isError: true }),
  });
  progress(liveToolRow({ status: "running" }));
  if (permissions[call.name] === "off") return failed(`${call.name} is off for this bot.`);
  let published: unknown;
  const api = toolApi({
    name: call.name,
    conversation: call.ref,
    task: taskId,
    docs: deps.docs,
    details: (value) => {
      published = value;
      progress(liveToolRow({ status: "running", taskId, details: value }));
    },
  });
  const runner = runners.get(call.name);
  try {
    const result = await deps.gate
      .run(
        {
          name: call.name,
          args: call.args,
          actionClass: runner ? actionClassOfRegistration(runner) : "commit",
          replaySafe: runner?.replay === "safe",
          ownerOnly: runner ? ownerOnlyOf(runner) : false,
          hooks: runner ? gateHooksOf(runner) : undefined,
          api,
          context: ctx,
          answers: "memory",
          userMessages: () => deps.userMessages(call.ref),
          instructions: async () => call.system || undefined,
          run: async () => `${call.ref}:${call.turn}`,
        },
        async (inner, final) => {
          progress(liveToolRow({ status: "running", taskId }));
          if (!runner) return unavailable(call.name);
          return ranToResult(await runner.execute(final, inner, ctx));
        },
      )
      .then(ranToResult);
    const content = resultText(result);
    return {
      content,
      ...(result.isError ? { isError: true } : {}),
      row: finishedToolRow({
        output: content,
        details: result.details ?? published,
        ...(result.isError ? { isError: true } : {}),
        ...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
      }),
    };
  } catch (error) {
    return failed(secretRedactor.scrub(errorText(error)));
  }
}

function toolApi(options: {
  name: string;
  conversation: number;
  task: number;
  docs?: Pick<DocumentReader, "snapshot">;
  details?: (value: JsonValue) => void;
}): ToolExecutionApi {
  const memos = new Map<string, JsonValue>();
  function memo<T extends JsonValue>(name: string, context: Context): Promise<T | undefined>;
  function memo<T extends JsonValue>(name: string, candidate: T, context: Context): Promise<T>;
  async function memo(name: string, ...rest: unknown[]) {
    if (rest.length >= 2 && !memos.has(name)) memos.set(name, toJson(rest[0]));
    return memos.get(name);
  }
  const own: Pick<
    ToolExecutionApi,
    "conversationId" | "taskId" | "wake" | "checkpoint" | "memo" | "snapshot" | "details"
  > = {
    conversationId: options.conversation as ConversationId,
    taskId: options.task as TaskId,
    wake: undefined,
    checkpoint: undefined,
    memo,
    snapshot: options.docs ? options.docs.snapshot.bind(options.docs) : async () => undefined,
    details: async (value) => {
      options.details?.(value);
    },
  };
  return new Proxy(own, {
    get(target, prop) {
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (prop in target) return Reflect.get(target, prop);
      throw new Error(
        `${options.name} needs the pi runtime (${prop}). A harness engine does not run that tool.`,
      );
    },
  }) as ToolExecutionApi;
}

function unavailable(name: string): ToolExecutionResult {
  return {
    output: [{ type: "text", text: `${name} is not available on this harness.` }],
    isError: true,
  };
}

function resultText(result: ToolExecutionResult): string {
  return (result.output ?? [])
    .map((block) => (block.type === "text" ? block.text : ""))
    .filter(Boolean)
    .join("\n");
}
