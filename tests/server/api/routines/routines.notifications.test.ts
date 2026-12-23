import type { Notification } from "@groot/core/notification/notifier";
import { describe, expect, it } from "vite-plus/test";
import { notifyRoutineRun } from "../../../../apps/web/src/core-plugins/routines/server/routines.notifications";

function fakeNotifier() {
  const sent: Notification[] = [];
  return { sent, notify: (n: Notification) => void sent.push(n) };
}

describe("routine notifications", () => {
  const run = { runId: "run-1", routineName: "Morning digest", bot: { id: "b1", name: "Ops bot" } };

  it("push a delivered run as the bot's message, opening its chat", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      { status: "delivered", text: "Checked GitHub: 3 new issues, 1 PR merged." },
      notifier,
    );
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]).toMatchObject({
      event: "routine.succeeded",
      title: "Morning digest",
      message: "Ops bot: Checked GitHub: 3 new issues, 1 PR merged.",
      path: "/chats/b1",
      urlTitle: "Open chat",
      priority: -1,
      ttlSeconds: 86_400,
      dedupeKey: "routine:run-1:delivered",
    });
  });

  it("push only the first run of a trouble streak, with its reason", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      { status: "failed", reason: "model error", first: true, pausedReason: null },
      notifier,
    );
    notifyRoutineRun(
      run,
      { status: "failed", reason: "model error", first: false, pausedReason: null },
      notifier,
    );
    notifyRoutineRun(
      run,
      { status: "needs_you", reason: "Needs a Gmail vault login", first: true, pausedReason: null },
      notifier,
    );
    expect(notifier.sent.map((n) => [n.title, n.message, n.path, n.priority])).toEqual([
      ["❌ Morning digest failed", "model error", "/tasks?tab=scheduled", 0],
      ["✋ Morning digest needs you", "Needs a Gmail vault login", "/tasks?tab=scheduled", 0],
    ]);
  });

  it("push the pause, not the run, when trouble pauses the routine", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      {
        status: "needs_you",
        reason: "Needs a Gmail vault login",
        first: false,
        pausedReason: "Paused after 3 runs in a row went wrong. Last: Needs a Gmail vault login",
      },
      notifier,
    );
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]).toMatchObject({
      title: "⏸️ Morning digest paused",
      message: "Paused after 3 runs in a row went wrong. Last: Needs a Gmail vault login",
      path: "/tasks?tab=scheduled",
      urlTitle: "Open schedules",
    });
  });
});
