import { useCallback, useState } from "react";
import type { ChatMessage } from "./chat-types";
import { viewOf } from "./tool-call-view";
import { readStored, writeStored } from "./browser-storage";

export type LiveLayout = "docked" | "pip";

const LIVE_LAYOUT_KEY = "tiny-agents:live-view-layout";

export function browserInUse(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) =>
      m.role === "assistant" &&
      m.toolCalls?.some((c) => {
        if (!c.name.startsWith("browser_")) return false;
        const view = viewOf(c);
        return view.phase === "running" || view.waitingOn === "takeover";
      }),
  );
}

function browsed(message: ChatMessage): boolean {
  return (
    message.role === "assistant" &&
    (message.toolCalls?.some((c) => c.name.startsWith("browser_")) ?? false)
  );
}

export function latestBrowserTurnKey(messages: readonly ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!browsed(messages[i]!)) continue;
    for (let j = i - 1; j >= 0; j--) {
      if (messages[j]!.role === "user") return messages[j]!.id;
    }
    return "turn:initial";
  }
  return null;
}

export function browserUsedThisTurn(messages: ChatMessage[], busy: boolean): boolean {
  let turnsBack = 0;
  let replied = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (browsed(message)) return true;
    if (message.role === "assistant") replied = true;
    if (message.role !== "user") continue;
    const undecided = turnsBack === 0 && (busy || !replied);
    if (!undecided) return false;
    turnsBack = 1;
    while (i > 0 && messages[i - 1].role === "user") i--;
  }
  return false;
}

export function computerInUse(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) =>
      m.role === "assistant" &&
      m.toolCalls?.some((c) => {
        if (!c.name.startsWith("computer_")) return false;
        const view = viewOf(c);
        return view.phase === "running" || view.waitingOn === "takeover";
      }),
  );
}

function readLayout(): LiveLayout {
  return readStored(LIVE_LAYOUT_KEY) === "pip" ? "pip" : "docked";
}

export function useLiveLayout() {
  const [layout, setLayoutState] = useState<LiveLayout>(readLayout);
  const setLayout = useCallback((next: LiveLayout) => {
    setLayoutState(next);
    writeStored(LIVE_LAYOUT_KEY, next);
  }, []);
  return [layout, setLayout] as const;
}
