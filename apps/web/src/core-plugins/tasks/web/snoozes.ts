import { useEffect, useState } from "react";
import { create } from "zustand";
import { readStoredJson, writeStored } from "../../../client/lib/browser-storage";
import type { Snoozes } from "./task-inbox";

const SNOOZES_KEY = "groot.home.snoozes";
const TICK_MS = 30_000;

function readSnoozes(now: number): Record<string, number> {
  const saved = readStoredJson(SNOOZES_KEY);
  if (typeof saved !== "object" || saved === null) return {};
  return Object.fromEntries(
    Object.entries(saved).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > now,
    ),
  );
}

interface SnoozeState {
  snoozes: Snoozes;
  snooze: (key: string, until: number) => void;
  wake: (key: string) => void;
}

export const useSnoozeStore = create<SnoozeState>((set, get) => {
  const save = (snoozes: Snoozes) => {
    writeStored(SNOOZES_KEY, JSON.stringify(snoozes));
    set({ snoozes });
  };
  return {
    snoozes: readSnoozes(Date.now()),
    snooze: (key, until) => save({ ...get().snoozes, [key]: until }),
    wake: (key) =>
      save(Object.fromEntries(Object.entries(get().snoozes).filter(([other]) => other !== key))),
  };
});

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), TICK_MS);
    return () => window.clearTimeout(timer);
  }, [now]);
  return now;
}
