import type { Notification } from "@groot/core/notification/notifier";
import { scrubText } from "@groot/core/notification/scrub";
import {
  eventPicker,
  type PlacedEvent,
} from "../../../server/api/notifications/notifications.slot";

export const T3CODE_EVENTS = [
  {
    event: "code.update",
    label: "Code updates",
    description: "Coding work handed to T3 Code finished or failed.",
    category: "notify",
    defaultEnabled: false,
    order: 130,
  },
  {
    event: "code.needs_you",
    label: "T3 Code needs you",
    description: "Coding work is waiting for your answer, or T3 Code needs a new sign-in.",
    category: "needs_input",
    defaultEnabled: true,
    order: 140,
  },
] as const satisfies readonly PlacedEvent[];

const eventOf = eventPicker(T3CODE_EVENTS);

export type CodeUpdateKind = "done" | "failed" | "needs_user";

export function codeUpdate(
  handoff: { id: string; title: string; path: string; from: string },
  kind: CodeUpdateKind,
  text: string | undefined,
  at: number | string,
): Notification {
  const from = handoff.from.charAt(0).toUpperCase() + handoff.from.slice(1);
  const title = {
    done: `✅ ${from} finished ${handoff.title}`,
    failed: `⚠️ ${from} could not finish ${handoff.title}`,
    needs_user: `✋ ${from} needs you on ${handoff.title}`,
  }[kind];
  return {
    ...eventOf(kind === "needs_user" ? "code.needs_you" : "code.update"),
    title,
    message: scrubText(text) ?? "Open it to see more.",
    path: handoff.path,
    urlTitle: "Open",
    priority: kind === "needs_user" ? 0 : -1,
    dedupeKey: `code:${handoff.id}:${kind}:${at}`,
  };
}

export function t3codeSignIn(detail: string, at: number): Notification {
  return {
    ...eventOf("code.needs_you"),
    title: "✋ Sign in to T3 Code again",
    message: detail,
    path: "/settings/mcp",
    urlTitle: "Open Settings",
    priority: 0,
    dedupeKey: `t3code:sign-in:${at}`,
  };
}
