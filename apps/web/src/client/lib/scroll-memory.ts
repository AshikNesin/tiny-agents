import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";

export interface HistoryEntry {
  key: string;
  back: boolean;
  from: string | null;
}

export const HistoryEntryContext = createContext<HistoryEntry | null>(null);

const STORE_KEY = "tiny-agents:scroll";
const KEPT = 60;
const SETTLE_MS = 2_000;
const HOLD_MS = 500;

type Kept = Record<string, unknown>;

function readAll(): Kept {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as Kept) : {};
  } catch {
    return {};
  }
}

let kept: Kept | undefined;

function recall(key: string): unknown {
  kept ??= readAll();
  return kept[key];
}

function remember(key: string, value: unknown): void {
  kept ??= readAll();
  delete kept[key];
  kept[key] = value;
  const keys = Object.keys(kept);
  for (const old of keys.slice(0, Math.max(0, keys.length - KEPT))) delete kept[old];
  try {
    window.sessionStorage.setItem(STORE_KEY, JSON.stringify(kept));
  } catch {
    return;
  }
}

const USER_INPUT = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

export interface ScrollKeeper<T> {
  read: (el: HTMLElement) => T;
  apply: (el: HTMLElement, saved: T) => boolean;
}

export function useScrollMemory<T>(
  ref: RefObject<HTMLElement | null>,
  scope: string,
  keeper: ScrollKeeper<T>,
  enabled = true,
): void {
  const entry = useContext(HistoryEntryContext);
  const keeperRef = useRef(keeper);
  useEffect(() => {
    keeperRef.current = keeper;
  });
  const key = entry ? `${entry.key}:${scope}` : null;
  const from = entry?.from ? `${entry.from}:${scope}` : null;
  const back = entry?.back ?? false;
  const live = useRef(key);
  useLayoutEffect(() => {
    live.current = key;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || key === null || !enabled) return;
    const saved = back
      ? ((recall(key) ?? (from === null ? undefined : recall(from))) as T | undefined)
      : undefined;
    let restoring = saved !== undefined;
    let frame = 0;
    const started = performance.now();
    const stop = () => {
      restoring = false;
      cancelAnimationFrame(frame);
    };
    let placedAt: number | null = null;
    const tryRestore = () => {
      if (!restoring || saved === undefined) return;
      const now = performance.now();
      const placed = keeperRef.current.apply(el, saved);
      if (placed) placedAt ??= now;
      const held = placedAt !== null && now - placedAt > HOLD_MS;
      if (held || now - started > SETTLE_MS) {
        stop();
        return;
      }
      frame = requestAnimationFrame(tryRestore);
    };
    tryRestore();
    let pending = 0;
    const save = () => {
      if (restoring || pending || live.current !== key) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        if (live.current === key) remember(key, keeperRef.current.read(el));
      });
    };
    const userStop = (event: Event) => {
      if (event.isTrusted) stop();
    };
    el.addEventListener("scroll", save, { passive: true });
    for (const type of USER_INPUT) el.addEventListener(type, userStop, { passive: true });
    return () => {
      stop();
      cancelAnimationFrame(pending);
      el.removeEventListener("scroll", save);
      for (const type of USER_INPUT) el.removeEventListener(type, userStop);
    };
  }, [ref, key, from, back, enabled]);
}

export const offsetKeeper: ScrollKeeper<number> = {
  read: (el) => Math.round(el.scrollTop),
  apply: (el, top) => {
    if (el.scrollHeight - el.clientHeight < top) return false;
    el.scrollTop = top;
    return true;
  },
};

export interface ReadingPosition {
  id: string;
  offset: number;
}

const NEAR_END_PX = 48;

export const readingKeeper: ScrollKeeper<ReadingPosition | null> = {
  read: (el) => {
    if (el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX) return null;
    const top = el.getBoundingClientRect().top;
    for (const item of el.querySelectorAll<HTMLElement>("[data-message-id]")) {
      const box = item.getBoundingClientRect();
      if (box.bottom > top) return { id: item.dataset.messageId ?? "", offset: box.top - top };
    }
    return null;
  },
  apply: (el, saved) => {
    if (saved === null) return true;
    if (el.hasAttribute("data-pending-scroll")) return false;
    const item = [...el.querySelectorAll<HTMLElement>("[data-message-id]")].find(
      (node) => node.dataset.messageId === saved.id,
    );
    if (!item) return false;
    const off = item.getBoundingClientRect().top - el.getBoundingClientRect().top - saved.offset;
    if (Math.abs(off) <= 1) return true;
    el.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
    el.scrollTop += off;
    return false;
  },
};
