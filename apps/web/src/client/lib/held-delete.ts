import { toast } from "sonner";
import { errorMessage } from "./errors";

export const DELETE_HOLD_MS = 6_000;

interface Held {
  timer: ReturnType<typeof setTimeout>;
  send: (closing: boolean) => void;
}

const held = new Map<string, Held>();

function sendAll(): void {
  for (const [key, entry] of held) {
    clearTimeout(entry.timer);
    held.delete(key);
    entry.send(true);
  }
}

let listening = false;

function listen(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("pagehide", sendAll);
}

function holdDelete(
  key: string,
  send: (closing: boolean) => void,
  ms = DELETE_HOLD_MS,
): { undo: () => boolean } {
  listen();
  const previous = held.get(key);
  if (previous) clearTimeout(previous.timer);
  const timer = setTimeout(() => {
    held.delete(key);
    send(false);
  }, ms);
  held.set(key, { timer, send });
  return {
    undo: () => {
      const entry = held.get(key);
      if (!entry || entry.send !== send) return false;
      clearTimeout(entry.timer);
      held.delete(key);
      return true;
    },
  };
}

export function dropHeldDeletes(): void {
  for (const entry of held.values()) clearTimeout(entry.timer);
  held.clear();
}

export function isHeld(key: string): boolean {
  return held.has(key);
}

function pageIsGoneSoNoOneToTell(): void {}

export function undoableDelete({
  key,
  title,
  description,
  hide,
  remove,
  failed,
  refresh,
  deleted,
}: {
  key: string;
  title: string;
  description?: string;
  hide: () => void;
  remove: (options: { keepalive?: boolean }) => Promise<unknown>;
  failed: string;
  refresh: () => void;
  deleted?: () => void;
}): void {
  hide();
  const hold = holdDelete(key, (closing) => {
    if (closing) {
      remove({ keepalive: true }).catch(pageIsGoneSoNoOneToTell);
      return;
    }
    remove({})
      .then(deleted, (error: unknown) => toast.error(errorMessage(error, failed)))
      .finally(refresh);
  });
  toast(title, {
    ...(description === undefined ? {} : { description }),
    duration: DELETE_HOLD_MS,
    action: {
      label: "Undo",
      onClick: () => {
        if (hold.undo()) refresh();
      },
    },
  });
}
