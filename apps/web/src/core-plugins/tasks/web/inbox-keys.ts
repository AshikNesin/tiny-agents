import { type RefObject, useEffect, useRef, useState } from "react";
import { isDialogOpen, isEditable } from "@groot/ui/hotkeys";
import type { InboxRow, InboxSection } from "./task-inbox";
import { markKeyboardDriving, type KeyCommand } from "../../../client/components/keys";
import { useBotsStore } from "../../../client/store/bots";
import { useHomeCursor } from "../../../client/store/ui";

export const spotOf = (section: InboxSection, row: InboxRow) => `${section.state}/${row.key}`;

export function useInboxCursor<Row extends { spot: string }>(rows: Row[]) {
  const [key, setKey] = useHomeCursor();
  const lastIndex = useRef(-1);
  const found = rows.findIndex((row) => row.spot === key);
  const cursor =
    found !== -1
      ? found
      : key !== null && lastIndex.current !== -1 && rows.length > 0
        ? Math.min(lastIndex.current, rows.length - 1)
        : -1;
  const current = cursor === -1 ? undefined : rows[cursor];
  useEffect(() => {
    if (rows.length === 0) return;
    lastIndex.current = cursor;
    const at = current?.spot ?? null;
    if (at !== key) setKey(at);
  });
  const step = (by: 1 | -1) => {
    if (rows.length === 0) return;
    const at = cursor === -1 ? (by === 1 ? 0 : rows.length - 1) : cursor + by;
    const next = rows[Math.min(Math.max(at, 0), rows.length - 1)];
    if (next) setKey(next.spot);
  };
  return { cursor, current, moveTo: setKey, step };
}

export function useArrival(loaded: boolean, needsYou: boolean, onList: () => void) {
  const botsLoaded = useBotsStore((s) => s.botsLoaded);
  const [arrival, setArrival] = useState<"list" | "box" | null>(null);
  const latest = useRef(onList);
  useEffect(() => {
    latest.current = onList;
  });
  useEffect(() => {
    if (arrival !== null || !loaded || !botsLoaded) return;
    setArrival(needsYou ? "list" : "box");
    if (needsYou) latest.current();
  }, [arrival, loaded, botsLoaded, needsYou]);
  return arrival;
}

const DIGIT = /^[1-9]$/;

export function useListKeysAroundFields(
  command: KeyCommand | undefined,
  list: RefObject<HTMLElement | null>,
) {
  const latest = useRef(command);
  useEffect(() => {
    latest.current = command;
  });
  useEffect(() => {
    const onDigit = (event: KeyboardEvent) => {
      if (!DIGIT.test(event.key) || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditable(event.target) || isDialogOpen()) return;
      const row = list.current?.querySelector<HTMLElement>("[data-highlighted]");
      if (row?.contains(event.target as Node)) return;
      event.stopPropagation();
      if (!row?.querySelector("[data-testid=question-card]")) return;
      event.preventDefault();
      row.focus({ preventScroll: true });
      row.dispatchEvent(new KeyboardEvent("keydown", { key: event.key, bubbles: true }));
    };
    window.addEventListener("keydown", onDigit, { capture: true });
    return () => window.removeEventListener("keydown", onDigit, { capture: true });
  }, [list]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const focused = document.activeElement;
      if (event.key === "Escape" && isEditable(focused) && !isDialogOpen()) {
        (focused as HTMLElement).blur();
        return;
      }
      if (event.key !== "Enter") return;
      if (focused && focused !== document.body && focused.closest(INTERACTIVE)) return;
      if (isDialogOpen() || latest.current?.enabled === false) return;
      if (!latest.current) return;
      event.preventDefault();
      markKeyboardDriving();
      latest.current.run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

const INTERACTIVE =
  "a[href], button, input, textarea, select, summary, [contenteditable='true'], [role='button'], [role='menuitem'], [role='option'], [role='tab']";
