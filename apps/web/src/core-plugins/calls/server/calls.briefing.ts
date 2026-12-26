import type { AgentRuntime, ToolInfo } from "@tiny-agents/agent";
import { gatedCall } from "@tiny-agents/agent/wire";
import { conversationRef } from "../../../server/api/bots/bots.conversation";
import { listOwnerWaitingTasks } from "../../tasks/server/public";
import { fallbackToolLabel, scrubAndClamp } from "./calls.text";

const MAX_BRIEFING_LINES = 4;

function toolInfoMap(runtime: AgentRuntime): Map<string, ToolInfo> {
  const map = new Map<string, ToolInfo>();
  for (const capability of runtime.listCapabilities()) {
    for (const tool of capability.tools) {
      map.set(tool.name, tool);
    }
  }
  return map;
}

export async function buildOpeningBriefing(input: {
  conversationId: string;
  runtime: AgentRuntime;
}): Promise<string[]> {
  const lines: string[] = [];
  const push = (text: string) => {
    if (lines.length >= MAX_BRIEFING_LINES) return;
    const clean = scrubAndClamp(text, 140);
    if (clean && !lines.includes(clean)) lines.push(clean);
  };

  const chat = await input.runtime.readChat(conversationRef(input.conversationId));
  const tools = toolInfoMap(input.runtime);
  for (const message of chat.messages) {
    for (const call of message.toolCalls ?? []) {
      if (call.status === "awaiting_approval") {
        const realName = gatedCall(call).name;
        const info = tools.get(realName);
        const label = info?.askLabel ?? info?.label ?? fallbackToolLabel(realName);
        push(`Approval waiting: ${label}`);
      } else if (call.status === "awaiting_answer") {
        const title = call.questions?.[0]?.question ?? "Question waiting";
        push(`Question waiting: ${title}`);
      }
    }
  }

  if (lines.length < MAX_BRIEFING_LINES) {
    const waiting = await listOwnerWaitingTasks(input.runtime);
    for (const title of waiting.needsYou) {
      push(`Task needs you: ${title}`);
    }
    for (const title of waiting.readyForReview) {
      push(`Task ready for review: ${title}`);
    }
  }

  return lines;
}
