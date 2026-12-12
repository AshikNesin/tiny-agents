import type { ChatMessage } from "./types";

export const SKIP_REPLY = "[skip]";

export const MAX_ANSWER_TEXT = 2_000;

export function isSkipReply(message: Pick<ChatMessage, "role" | "text" | "toolCalls">): boolean {
  return (
    message.role === "assistant" &&
    message.text.trim() === SKIP_REPLY &&
    (message.toolCalls?.length ?? 0) === 0
  );
}

export function defaultPermission(tool: {
  askOnly?: boolean;
  readOnly?: boolean;
  allowByDefault?: boolean;
}): "allow" | "ask" {
  if (tool.askOnly) return "ask";
  return tool.readOnly || tool.allowByDefault ? "allow" : "ask";
}

export const CALL_TOOL_NAME = "call_tool";

export function gatedCall(call: { name: string; args?: Record<string, unknown> }): {
  name: string;
  args: Record<string, unknown>;
} {
  const args = call.args ?? {};
  if (call.name !== CALL_TOOL_NAME) return { name: call.name, args };
  const inner =
    typeof args.name === "string" ? args.name : typeof args.tool === "string" ? args.tool : "";
  if (inner.trim() === "") return { name: call.name, args };
  const innerArgs = args.arguments;
  return {
    name: inner,
    args:
      innerArgs && typeof innerArgs === "object" && !Array.isArray(innerArgs)
        ? (innerArgs as Record<string, unknown>)
        : {},
  };
}
