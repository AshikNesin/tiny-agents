import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { animate } from "motion/react";
import { spring } from "../vendor/fluid/lib/springs";
import { useIsoLayoutEffect } from "./use-iso-layout-effect.internal";

export interface HighlightStore {
  get: () => number | null;
  subscribe: (listener: () => void) => () => void;
}

export function useHighlightStore(activeIndex: number | null) {
  const highlightRef = useRef<number | null>(null);
  const listenersRef = useRef(new Set<() => void>());
  const highlight = useMemo<HighlightStore>(
    () => ({
      get: () => highlightRef.current,
      subscribe: (listener) => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
    }),
    [],
  );
  useIsoLayoutEffect(() => {
    highlightRef.current = activeIndex;
    listenersRef.current.forEach((listener) => listener());
  }, [activeIndex]);
  return { highlight, highlightRef };
}

export function useScrollToRow(listRef: RefObject<HTMLDivElement | null>, reduceMotion: boolean) {
  const scrollAnimationRef = useRef<{ stop: () => void } | null>(null);
  const scrollToRow = useCallback(
    (index: number, mode: "center" | "top") => {
      const list = listRef.current;
      const viewport = list?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
      if (!list || !viewport) return;
      scrollAnimationRef.current?.stop();
      scrollAnimationRef.current = null;
      if (mode === "top" || index === 0) {
        viewport.scrollTop = 0;
        return;
      }
      const row = list.querySelector<HTMLElement>(`[data-fluid-hover-index="${index}"]`);
      if (!row) return;
      const rowTop = row.offsetTop + list.offsetTop;
      const target = Math.max(
        0,
        Math.min(
          rowTop + row.offsetHeight / 2 - viewport.clientHeight / 2,
          viewport.scrollHeight - viewport.clientHeight,
        ),
      );
      if (reduceMotion) {
        viewport.scrollTop = target;
        return;
      }
      scrollAnimationRef.current = animate(viewport.scrollTop, target, {
        ...spring.fast,
        onUpdate: (value) => {
          viewport.scrollTop = value;
        },
      });
    },
    [reduceMotion],
  );
  useEffect(() => () => scrollAnimationRef.current?.stop(), []);
  return scrollToRow;
}

export function useMeasuredHeight() {
  const columnRef = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    const el = columnRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setHeight(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { columnRef, height };
}
