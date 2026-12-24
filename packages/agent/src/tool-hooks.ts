import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { z } from "zod";
import { schemaFor } from "@tiny-agents/std";
import { durableMemo, toJson } from "./durable-json";

export interface ToolCallView {
  readonly name: string;
  readonly args: unknown;
  readonly conversationId: number;
}

export interface ToolBeforeAnswer {
  args?: unknown;
  decision?: "ask" | "deny";
  reason?: string;
}

export interface ToolResultView {
  readonly text: string;
  readonly isError: boolean;
}

export interface ToolHooks {
  readonly id: string;
  before?(call: ToolCallView): ToolBeforeAnswer | void | Promise<ToolBeforeAnswer | void>;
  after?(
    call: ToolCallView,
    result: ToolResultView,
  ): { text: string } | void | Promise<{ text: string } | void>;
}

const TOOL_HOOK_TIMEOUT_MS = 10_000;

interface BeforeOutcome {
  args?: JsonValue;
  ask: boolean;
  deny?: string;
}

const beforeMemo = durableMemo(
  "gate:hooks-before",
  schemaFor<BeforeOutcome>()(
    z.object({ args: z.json().optional(), ask: z.boolean(), deny: z.string().optional() }),
  ),
);

function withinLimit<T>(id: string, work: () => T | Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`The ${id} plugin's tool hook took over ${TOOL_HOOK_TIMEOUT_MS} ms`)),
      TOOL_HOOK_TIMEOUT_MS,
    );
    timer.unref?.();
  });
  return Promise.race([Promise.resolve().then(work), late]).finally(() => clearTimeout(timer));
}

async function decideBefore(
  hooks: readonly ToolHooks[],
  call: ToolCallView,
  report: (error: unknown) => void,
): Promise<BeforeOutcome> {
  let args = call.args;
  let changed = false;
  let ask = false;
  for (const hook of hooks) {
    if (!hook.before) continue;
    let answer: ToolBeforeAnswer | void;
    try {
      answer = await withinLimit(hook.id, () => hook.before!({ ...call, args }));
    } catch (error) {
      report(new Error(`The ${hook.id} plugin's check on ${call.name} failed`, { cause: error }));
      return { ask, deny: `${call.name} did not run: the ${hook.id} plugin's check on it failed.` };
    }
    if (!answer) continue;
    if (answer.decision === "deny") {
      return {
        ask,
        deny: `${call.name} did not run: the ${hook.id} plugin refused it${answer.reason ? `. ${answer.reason}` : "."}`,
      };
    }
    if (answer.decision === "ask") ask = true;
    if (answer.args !== undefined) {
      args = answer.args;
      changed = true;
    }
  }
  return { ask, ...(changed ? { args: toJson(args) } : {}) };
}

export async function toolHooksBefore(
  hooks: readonly ToolHooks[],
  call: ToolCallView,
  api: Pick<ToolExecutionApi, "memo">,
  context: Context,
  report: (error: unknown) => void,
): Promise<BeforeOutcome> {
  if (!hooks.some((hook) => hook.before)) return { ask: false };
  const stored = await beforeMemo.read(api, context);
  if (stored) return stored;
  return beforeMemo.keep(api, await decideBefore(hooks, call, report), context);
}

function textOf(result: ToolExecutionResult): string {
  return (result.output ?? [])
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n");
}

export async function toolHooksAfter(
  hooks: readonly ToolHooks[],
  call: ToolCallView,
  result: ToolExecutionResult,
  report: (error: unknown) => void,
): Promise<ToolExecutionResult> {
  const isError = result.isError === true;
  let text = textOf(result);
  let changed = false;
  for (const hook of hooks) {
    if (!hook.after) continue;
    try {
      const answer = await withinLimit(hook.id, () => hook.after!(call, { text, isError }));
      if (!answer) continue;
      text = answer.text;
      changed = true;
    } catch (error) {
      report(new Error(`The ${hook.id} plugin's hook after ${call.name} failed`, { cause: error }));
    }
  }
  if (!changed) return result;
  const kept = (result.output ?? []).filter((block) => block.type !== "text");
  return { ...result, output: [{ type: "text", text }, ...kept] };
}
