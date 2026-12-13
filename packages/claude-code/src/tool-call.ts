import type { ChatToolCall, ConversationRef, ToolCallRow } from "@tiny-agents/agent";
import type { ToolResultPayload } from "@tiny-agents/claude-worker";
import type { ToolUseCall } from "./client";
import type { ClaudeSession, LiveTurn } from "./session";
import type { ClaudeReply } from "./transcript";

export interface ToolCallHost {
  emit(ref: ConversationRef): void;
  appendReply(ref: ConversationRef, session: ClaudeSession, reply: ClaudeReply): Promise<void>;
  ownerWait(
    ref: ConversationRef,
    live: LiveTurn,
    toolUseId: string,
    status: ChatToolCall["status"],
  ): void;
}

export async function runToolCall(
  host: ToolCallHost,
  ref: ConversationRef,
  session: ClaudeSession,
  live: LiveTurn,
  call: ToolUseCall,
): Promise<ToolResultPayload> {
  const args = asRecord(call.input);
  const row = (fields: ToolCallRow) => {
    if (live.closed) return;
    const tool: ChatToolCall = { id: call.toolUseId, name: call.name, args, ...fields };
    upsertTool(live.reply, tool);
    host.ownerWait(ref, live, call.toolUseId, tool.status);
    host.emit(ref);
  };
  const result = await session.tools.run(
    { ref, turn: live.turnId, name: call.name, args, system: session.system },
    row,
  );
  row(result.row);
  if (!live.closed) void host.appendReply(ref, session, live.reply);
  return { content: result.content, ...(result.isError ? { isError: true } : {}) };
}

function upsertTool(reply: ClaudeReply, tool: ChatToolCall): void {
  const tools = reply.toolCalls ? [...reply.toolCalls] : [];
  const index = tools.findIndex((item) => item.id === tool.id);
  if (index >= 0) tools[index] = tool;
  else tools.push(tool);
  reply.toolCalls = tools;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value))
    return value as Record<string, unknown>;
  return { value };
}
