import type { Notification } from "@groot/core/notification/notifier";
import { scrubText } from "@groot/core/notification/scrub";
import {
  eventPicker,
  type PlacedEvent,
} from "../../../server/api/notifications/notifications.slot";

export const SELF_HEAL_EVENTS = [
  {
    event: "self_heal.needs_you",
    label: "Self-heal needs you",
    description: "An error needs a setting changed, your decision, or your answer on its fix.",
    category: "needs_input",
    defaultEnabled: true,
    order: 150,
  },
  {
    event: "self_heal.fixed",
    label: "Self-heal fixed something",
    description: "A fix is live and the error stayed away for a day.",
    category: "notify",
    defaultEnabled: true,
    order: 160,
  },
] as const satisfies readonly PlacedEvent[];

const eventOf = eventPicker(SELF_HEAL_EVENTS);

const SELF_HEAL_PATH = "/settings/self-heal";

export interface SelfHealNeed {
  id: string;
  state: string;
  title: string;
  text: string;
}

export function selfHealNeedsYou(needs: readonly SelfHealNeed[]): Notification {
  const [first] = needs;
  const one = needs.length === 1 && first;
  return {
    ...eventOf("self_heal.needs_you"),
    title: one ? `🩹 ${scrubText(first.title, 80)}` : `🩹 ${needs.length} errors need you`,
    message: one
      ? (scrubText(first.text) ?? "Open it to decide.")
      : needs.map((need) => `• ${scrubText(need.title, 80)}`).join("\n"),
    path: SELF_HEAL_PATH,
    urlTitle: "Open self-heal",
    priority: 0,
    dedupeKey: `self-heal:${needs.map((need) => `${need.id}:${need.state}`).join(",")}`,
  };
}

export function selfHealFixed(id: string, title: string, proven: boolean): Notification {
  return {
    ...eventOf("self_heal.fixed"),
    title: `✅ Fixed: ${scrubText(title, 80)}`,
    message: proven
      ? "It has not come back in a day. Open it to see the chats it broke."
      : "It has not come back in a day, but it was rare, so that is not proof.",
    path: SELF_HEAL_PATH,
    urlTitle: "Open self-heal",
    priority: -1,
    dedupeKey: `self-heal:${id}:fixed`,
  };
}

export function selfHealBlocked(message: string, at: number): Notification {
  return {
    ...eventOf("self_heal.needs_you"),
    title: "🩹 Self-heal is stuck",
    message: scrubText(message) ?? message,
    path: SELF_HEAL_PATH,
    urlTitle: "Open self-heal",
    priority: 0,
    dedupeKey: `self-heal:blocked:${at}`,
  };
}
