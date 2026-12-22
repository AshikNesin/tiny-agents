import { describe, expect, it } from "vite-plus/test";
import { taskState, type StatedTask } from "../../../../apps/web/src/shared/task-state";

const handed: StatedTask = {
  status: "in_progress",
  assigned: true,
  conversationId: "7",
  waits: { approvals: 0, questions: 0 },
  code: [],
  trouble: null,
  waitingFor: null,
  result: null,
};

const handoff = (status: StatedTask["code"][number]["status"], dismissed = false) => ({
  status,
  dismissed,
});

describe("taskState", () => {
  it("keeps a task nobody was handed as a plain to-do", () => {
    expect(taskState({ ...handed, assigned: false, conversationId: null }, false)).toBe("todo");
  });

  it("puts an open question ahead of the bot still working", () => {
    expect(taskState({ ...handed, waits: { approvals: 0, questions: 1 } }, true)).toBe("needs_you");
    expect(taskState({ ...handed, waits: { approvals: 1, questions: 0 } }, true)).toBe("needs_you");
  });

  it("needs the owner when the work ran into trouble", () => {
    expect(taskState({ ...handed, trouble: "The model failed." }, false)).toBe("needs_you");
  });

  it("is working while a turn runs, even with an older result", () => {
    expect(taskState({ ...handed, result: "Draft one" }, true)).toBe("working");
  });

  it("waits when the bot named someone else to wait for", () => {
    expect(taskState({ ...handed, result: "Asked Priya", waitingFor: "Priya" }, false)).toBe(
      "waiting",
    );
  });

  it("is ready for review once the bot reported and stopped", () => {
    expect(taskState({ ...handed, result: "Booked for Friday" }, false)).toBe("review");
  });

  it("is a suggestion until someone starts it", () => {
    expect(taskState({ ...handed, conversationId: null }, false)).toBe("suggested");
  });

  it("counts a task with a thread as handed over even when its bot is gone", () => {
    expect(taskState({ ...handed, assigned: false, result: "Booked" }, false)).toBe("review");
  });

  it("needs the owner when it went wrong before any bot started on it", () => {
    expect(
      taskState({ ...handed, conversationId: null, trouble: "It could not start." }, false),
    ).toBe("needs_you");
  });

  it("stays done whatever else is true", () => {
    const busy = { ...handed, status: "done" as const, waits: { approvals: 1, questions: 1 } };
    expect(taskState(busy, true)).toBe("done");
  });

  it("is working while coding work starts, runs or stops, with an older result", () => {
    for (const status of ["starting", "running", "stopping"] as const) {
      expect(taskState({ ...handed, result: "Draft", code: [handoff(status)] }, false)).toBe(
        "working",
      );
    }
    expect(taskState({ ...handed, result: "Draft", code: [handoff("done")] }, false)).toBe(
      "review",
    );
  });

  it("needs the owner while coding work asks, until the owner dismisses it", () => {
    const asking = { ...handed, result: "Draft", code: [handoff("needs_user")] };
    expect(taskState(asking, false)).toBe("needs_you");
    expect(taskState({ ...asking, code: [handoff("needs_user", true)] }, false)).toBe("review");
  });

  it("needs the owner when the latest coding work was never sent", () => {
    const unsent = { ...handed, result: "Draft", code: [handoff("done"), handoff("unsent")] };
    expect(taskState(unsent, false)).toBe("needs_you");
    const resent = { ...handed, result: "Draft", code: [handoff("unsent"), handoff("done")] };
    expect(taskState(resent, false)).toBe("review");
  });
});
