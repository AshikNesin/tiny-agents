import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { botsApi } from "./bots-api";
import type { OwnerAnswer } from "./chat-types";
import { errorMessage } from "./errors";
import { computerBotApi } from "./live-api";

export interface OwnerActions {
  decideApproval(
    taskId: number,
    decision: "approved" | "denied",
    options?: { alwaysAllow?: string; grant?: boolean; everyBot?: boolean },
  ): Promise<unknown>;
  answerQuestions(taskId: number, answers: OwnerAnswer[] | null): Promise<unknown>;
  forgetAlwaysAllow?(tool: string, everyBot: boolean): Promise<unknown>;
  approvalIntent?(taskId: number): Promise<{ intent: string | null }>;
  handBackComputer?(): Promise<unknown>;
  skipHint?: string;
}

export const showLiveEvent = (kind: "browser" | "computer") => `tiny-agents:show-${kind}`;

export function showLivePanel(kind: "browser" | "computer"): void {
  window.dispatchEvent(new Event(showLiveEvent(kind)));
}

function httpOwnerActions(botId: string): OwnerActions {
  return {
    decideApproval: (taskId, decision, options = {}) =>
      botsApi.decideApproval({
        params: { id: botId, taskId },
        body: {
          decision,
          ...(options.alwaysAllow ? { alwaysAllow: options.alwaysAllow } : {}),
          ...(options.grant ? { grant: options.grant } : {}),
          ...(options.everyBot ? { everyBot: options.everyBot } : {}),
        },
      }),
    answerQuestions: (taskId, answers) =>
      botsApi.answerQuestions({
        params: { id: botId, taskId },
        body: answers ? { answers } : { dismissed: true },
      }),
    approvalIntent: (taskId) => botsApi.approvalIntent({ params: { id: botId, taskId } }),
    forgetAlwaysAllow: async (tool, everyBot) => {
      if (everyBot) return botsApi.forgetEveryBotTool({ params: { tool } });
      const bot = await botsApi.get({ params: { id: botId } });
      const { [tool]: _forgotten, ...toolPermissions } = bot.toolPermissions;
      return botsApi.update({ params: { id: botId }, body: { toolPermissions } });
    },
    handBackComputer: () =>
      computerBotApi.driver({ params: { id: botId }, body: { driver: "agent" } }),
  };
}

const OwnerActionsContext = createContext<OwnerActions | undefined>(undefined);

export function OwnerActionsProvider({
  actions,
  children,
}: {
  actions: OwnerActions | undefined;
  children: ReactNode;
}) {
  return <OwnerActionsContext.Provider value={actions}>{children}</OwnerActionsContext.Provider>;
}

export function useOwnerActions(): OwnerActions | undefined {
  return useContext(OwnerActionsContext);
}

export function useOwnerDecision(failure: string, { settle = true }: { settle?: boolean } = {}) {
  const [pending, setPending] = useState<string | null>(null);
  const inFlight = useRef(false);
  const run = async (decide: () => Promise<unknown>, key = "default") => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(key);
    try {
      await decide();
      if (settle) {
        inFlight.current = false;
        setPending(null);
      }
    } catch (error) {
      toast.error(errorMessage(error, failure));
      inFlight.current = false;
      setPending(null);
    }
  };
  return { busy: pending !== null, pending, run };
}

export function useHttpOwnerActions(botId: string): OwnerActions {
  return useMemo(() => httpOwnerActions(botId), [botId]);
}
