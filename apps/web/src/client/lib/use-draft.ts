import { useMemo, useSyncExternalStore } from "react";
import { parseJson } from "@tiny-agents/std";
import type { z } from "zod";
import { useUiStore } from "../store/ui";
import { readStored, subscribeStored, writeStored } from "./browser-storage";

export interface Draft<T> {
  value: T;
  update: (change: (current: T) => T) => void;
  clear: () => void;
  submitting: boolean;
  submit: (
    send: (value: T) => Promise<unknown>,
    refused: (now: T, sent: T) => T,
  ) => Promise<"sent" | "kept" | "busy">;
}

function storedDraftNoLongerFits<T>(empty: T): T {
  return empty;
}

function parseDraft<S extends z.ZodType>(
  raw: string | null,
  schema: S,
  empty: z.infer<S>,
): z.infer<S> {
  if (raw === null) return empty;
  try {
    return parseJson("A stored draft", raw, schema);
  } catch {
    return storedDraftNoLongerFits(empty);
  }
}

export function useDraft<S extends z.ZodType>(
  key: string,
  schema: S,
  empty: z.infer<S>,
): Draft<z.infer<S>> {
  const raw = useSyncExternalStore(subscribeStored, () => readStored(key));
  const value = useMemo(() => parseDraft(raw, schema, empty), [raw, schema, empty]);
  const submitting = useUiStore((s) => s.draftsSending.includes(key));
  const current = () => parseDraft(readStored(key), schema, empty);
  const clear = () => writeStored(key, null);
  return {
    value,
    update: (change) => {
      const next = JSON.stringify(change(current()));
      writeStored(key, next === JSON.stringify(empty) ? null : next);
    },
    clear,
    submitting,
    submit: async (send, refused) => {
      if (useUiStore.getState().draftsSending.includes(key)) return "busy";
      useUiStore.getState().setDraftSending(key, true);
      const sent = current();
      const putBack = () => {
        const now = current();
        const typedMeanwhile = JSON.stringify(now) !== JSON.stringify(empty);
        writeStored(key, JSON.stringify(typedMeanwhile ? refused(now, sent) : sent));
      };
      clear();
      try {
        if ((await send(sent)) !== "kept") return "sent";
        putBack();
        return "kept";
      } catch (error) {
        putBack();
        throw error;
      } finally {
        useUiStore.getState().setDraftSending(key, false);
      }
    },
  };
}
