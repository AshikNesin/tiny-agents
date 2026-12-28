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

  it("push a failure only when it becomes an ask: the second in a row", () => {
    const notifier = fakeNotifier();
    const failed = (streak: number, previous: "failed" | "needs_you" | null) =>
      notifyRoutineRun(
        run,
        { status: "failed", reason: "model error", streak, previous, pausedReason: null },
        notifier,
      );
    failed(1, null);
    expect(notifier.sent).toEqual([]);
    failed(2, "failed");
    failed(3, "failed");
    expect(notifier.sent.map((n) => [n.title, n.message, n.path, n.priority])).toEqual([
      ["❌ Morning digest failed", "model error", "/tasks?tab=scheduled", 0],
    ]);
  });

  it("push a run that needs the owner at once, and not again for the failure after it", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      {
        status: "needs_you",
        reason: "Needs a Gmail vault login",
        streak: 1,
        previous: null,
        pausedReason: null,
      },
      notifier,
    );
    notifyRoutineRun(
      run,
      {
        status: "failed",
        reason: "model error",
        streak: 2,
        previous: "needs_you",
        pausedReason: null,
      },
      notifier,
    );
    expect(notifier.sent.map((n) => [n.title, n.message])).toEqual([
      ["✋ Morning digest needs you", "Needs a Gmail vault login"],
    ]);
  });

  it("push the pause when the pause is what opens the ask", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      {
        status: "failed",
        reason: "model error",
        streak: 1,
        previous: null,
        pausedReason: "Paused after 1 run went wrong. Last: model error",
      },
      notifier,
    );
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]).toMatchObject({
      title: "⏸️ Morning digest paused",
      message: "Paused after 1 run went wrong. Last: model error",
      path: "/tasks?tab=scheduled",
      urlTitle: "Open schedules",
    });
  });
});
