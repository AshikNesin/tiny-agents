import type { KeyboardEvent } from "react";

type KeyEvent = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "nativeEvent">;

export function isModEnter(event: KeyEvent): boolean {
  return (
    event.key === "Enter" &&
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.nativeEvent.isComposing
  );
}

export function isModSave(event: KeyEvent): boolean {
  return event.key.toLowerCase() === "s" && (event.metaKey || event.ctrlKey) && !event.altKey;
}

export function submitOnModEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (!isModEnter(event)) return;
  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
}
