import { describe, expect, it } from "vite-plus/test";
import {
  approvalRequested,
  botMessage,
  credentialRequested,
  inputReminder,
  questionAsked,
  runFailed,
  runLongDone,
  systemStarted,
  takeoverRequested,
  vaultAlert,
} from "../../../../apps/web/src/server/api/notifications/notifications.events";
import {
  routineMessage,
  routineTrouble,
} from "../../../../apps/web/src/core-plugins/routines/server/routines.notifications";
import {
  selfHealBlocked,
  selfHealFixed,
  selfHealNeedsYou,
} from "../../../../apps/web/src/core-plugins/self-heal/server/self-heal.notifications";
import {
  codeUpdate,
  t3codeSignIn,
} from "../../../../apps/web/src/core-plugins/t3code/server/t3code.notifications";
import {
  morningBrief,
  taskUpdate,
} from "../../../../apps/web/src/core-plugins/tasks/server/tasks.notifications";

const bot = { id: "b1", name: "Scout", conversationId: 7 };
const task = { id: "t1", title: "Book a table", botId: "b1", botName: "Scout" };
const handoff = { id: "h1", title: "Fix the cart", path: "/tasks/t1", from: "the sandbox" };
const run = { runId: "r1", routineName: "Digest", bot: { id: "b1", name: "Scout" } };

describe("a notification's category", () => {
  it("is the one its event is listed under in Settings", () => {
    const sent = [
      approvalRequested(bot, 1, "exec"),
      takeoverRequested(bot, 1),
      credentialRequested(bot, 1, undefined, undefined),
      questionAsked(bot, 1),
      inputReminder(bot, "question", 1, 15),
      routineMessage(run, "Three new posts."),
      routineTrouble(run, "failed"),
      morningBrief("Two things need you.", "2026-01-05"),
      taskUpdate(task, { kind: "ready", text: "Booked.", key: "k" }),
      taskUpdate(task, { kind: "trouble", text: "No tables.", key: "k" }),
      runFailed(bot, 1),
      runLongDone(bot, 1, 12),
      botMessage(bot, 1, ["Hello"]),
      codeUpdate(handoff, "done", undefined, 1),
      codeUpdate(handoff, "failed", undefined, 1),
      codeUpdate(handoff, "needs_user", undefined, 1),
      t3codeSignIn("Signed out.", 1),
      selfHealNeedsYou([{ id: "f1", state: "proposed", title: "Crash", text: "It crashed." }]),
      selfHealFixed("f1", "Crash", true),
      selfHealBlocked("Stuck.", 1),
      vaultAlert("revealed", "Secret shown", "A secret was shown."),
      systemStarted("test"),
    ].map((notification) => [notification.event, notification.category]);

    expect(sent).toEqual([
      ["approval.requested", "needs_input"],
      ["approval.requested", "needs_input"],
      ["credential.requested", "needs_input"],
      ["question.asked", "needs_input"],
      ["input.reminder", "needs_input"],
      ["routine.succeeded", "notify"],
      ["routine.failed", "notify"],
      ["brief.morning", "notify"],
      ["task.ready", "notify"],
      ["task.failed", "notify"],
      ["run.failed", "notify"],
      ["run.long_done", "notify"],
      ["bot.message", "notify"],
      ["code.update", "notify"],
      ["code.update", "notify"],
      ["code.needs_you", "needs_input"],
      ["code.needs_you", "needs_input"],
      ["self_heal.needs_you", "needs_input"],
      ["self_heal.fixed", "notify"],
      ["self_heal.needs_you", "needs_input"],
      ["vault.alert", "security"],
      ["system.started", "system"],
    ]);
  });
});
