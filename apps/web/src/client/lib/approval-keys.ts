import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { ChatMessage } from "./chat-types";

interface ApprovalHandlers {
  approve(): void;
  deny(): void;
}

interface ApprovalKeysState {
  cards: Record<number, ApprovalHandlers>;
  target: number | null;
  register(taskId: number, handlers: ApprovalHandlers): () => void;
  aim(taskId: number | null): void;
}

export const useApprovalKeys = create<ApprovalKeysState>((set, get) => ({
  cards: {},
  target: null,
  register: (taskId, handlers) => {
    set((state) => ({ cards: { ...state.cards, [taskId]: handlers } }));
    return () => {
      if (get().cards[taskId] !== handlers) return;
      set((state) => {
        const { [taskId]: _gone, ...cards } = state.cards;
        return { cards };
      });
    };
  },
  aim: (target) => set({ target }),
}));

export function useApprovalCardKeys(taskId: number, approve: () => void, deny: () => void) {
  const latest = useRef({ approve, deny });
  useEffect(() => {
    latest.current = { approve, deny };
  });
  const register = useApprovalKeys((s) => s.register);
  useEffect(
    () =>
      register(taskId, {
        approve: () => latest.current.approve(),
        deny: () => latest.current.deny(),
      }),
    [register, taskId],
  );
  return useApprovalKeys((s) => s.target === taskId);
}

export function useAimApprovals(candidates: readonly number[]) {
  const cards = useApprovalKeys((s) => s.cards);
  const aim = useApprovalKeys((s) => s.aim);
  const target = candidates.find((taskId) => cards[taskId] !== undefined) ?? null;
  useEffect(() => {
    if (target === null) return;
    aim(target);
    return () => {
      if (useApprovalKeys.getState().target === target) aim(null);
    };
  }, [aim, target]);
  return target;
}

export function pendingApprovals(messages: readonly ChatMessage[]): number[] {
  return messages.flatMap((message) =>
    message.role === "assistant"
      ? (message.toolCalls ?? []).flatMap((call) =>
          call.status === "awaiting_approval" && call.taskId !== undefined ? [call.taskId] : [],
        )
      : [],
  );
}
