import type { AgentRuntime } from "@tiny-agents/agent";
import { conversationRef } from "../../../server/api/bots/bots.conversation";
import type { ActiveCall } from "./calls.active";
import { startServerRedial, type RedialHost } from "./calls.redial";

export function waitsOnOwner(runtime: AgentRuntime, active: ActiveCall): boolean {
  const convRef = conversationRef(active.conversationId);
  return runtime.pendingApprovals(convRef) > 0 || runtime.pendingQuestions(convRef) > 0;
}

export function workRuns(runtime: AgentRuntime, active: ActiveCall): boolean {
  return runtime.isBusy(conversationRef(active.conversationId)) && !waitsOnOwner(runtime, active);
}

export function holdLineAwake(active: ActiveCall, runtime: AgentRuntime, host: RedialHost): void {
  const held = active.botBusy || waitsOnOwner(runtime, active);
  active.line.keepAwake?.(held);
  if (held && active.status === "asleep") startServerRedial(active, "wake", host);
}
