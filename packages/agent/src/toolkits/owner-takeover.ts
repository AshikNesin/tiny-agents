import type { Context } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { oneLine } from "@tiny-agents/std";
import { Type } from "typebox";
import { refuseUnattended, unattendedOnce, type WaitTracker } from "../waiting";
import { fail } from "./result";

export const takeoverParameters = Type.Object({
  reason: Type.String({
    minLength: 1,
    maxLength: 300,
    description: "What the owner should do",
  }),
});

const TAKEOVER_WAIT_MS = 15 * 60_000;

export type ChatTakeover = {
  status: "pending" | "released" | "expired";
  reason: string;
};

export function takeoverDetails(
  status: ChatTakeover["status"],
  reason: string,
): { takeover: ChatTakeover } {
  return { takeover: { status, reason } };
}

export function takeoverOf(details: unknown): ChatTakeover | undefined {
  const own = details && typeof details === "object" ? (details as Record<string, unknown>) : {};
  const takeover = own.takeover as Record<string, unknown> | undefined;
  if (!takeover || typeof takeover !== "object") return undefined;
  const status = takeover.status;
  if (status !== "pending" && status !== "released" && status !== "expired") return undefined;
  return { status, reason: typeof takeover.reason === "string" ? takeover.reason : "" };
}

export interface OwnerTakeover<Target> {
  tool: string;
  thing: "browser" | "computer";
  tracker: WaitTracker | undefined;
  target(): Promise<Target>;
  waitMs: number | undefined;
  wait(target: Target, reason: string, ms: number): Promise<"released" | "timeout">;
  describe(error: unknown): string;
}

interface HandedBack<Target> {
  target: Target;
  reason: string;
}

export type TakeoverEnd<Target> = { back: HandedBack<Target> } | { result: ToolExecutionResult };

export async function ownerTakesOver<Target>(
  api: ToolExecutionApi,
  context: Context,
  asked: string,
  takeover: OwnerTakeover<Target>,
): Promise<TakeoverEnd<Target>> {
  const { tool, thing, tracker } = takeover;
  if (await unattendedOnce(api, context, `${thing}:unattended`)) {
    return {
      result: refuseUnattended(
        `Nobody can take over the ${thing} here: this is a scheduled routine run. Finish without it and say what was needed.`,
      ),
    };
  }
  const conversation = Number(api.conversationId);
  const task = Number(api.taskId);
  const target = await takeover.target();
  const reason = oneLine(asked);
  await api.details(takeoverDetails("pending", reason), context);
  tracker?.add(conversation, task, { tool, preview: reason });
  let outcome: "released" | "timeout";
  try {
    outcome = await takeover.wait(target, reason, takeover.waitMs ?? TAKEOVER_WAIT_MS);
  } catch (error) {
    return { result: fail(takeover.describe(error)) };
  } finally {
    tracker?.remove(conversation, task);
  }
  if (outcome === "released") return { back: { target, reason } };
  return {
    result: {
      output: [
        {
          type: "text",
          text: `The owner has not handed the ${thing} back yet. Tell them what you need and stop here.`,
        },
      ],
      isError: true,
      details: takeoverDetails("expired", reason),
    },
  };
}
