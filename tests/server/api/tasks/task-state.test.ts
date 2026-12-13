import { describe, expect, it } from "vite-plus/test";
import {
  splitWaitingLine,
  taskState,
  type TaskFacts,
} from "../../../../apps/web/src/shared/task-state";

const handed: TaskFacts = {
  status: "in_progress",
  delegated: true,
  started: true,
  busy: false,
  waits: 0,
  trouble: null,
  waitingFor: null,
  result: null,
};

describe("taskState", () => {
  it("keeps a task nobody was handed as a plain to-do", () => {
    expect(taskState({ ...handed, delegated: false, started: false })).toBe("todo");
  });

  it("puts an open question ahead of the bot still working", () => {
    expect(taskState({ ...handed, busy: true, waits: 1 })).toBe("needs_you");
  });

  it("needs the owner when the work ran into trouble", () => {
    expect(taskState({ ...handed, trouble: "The model failed." })).toBe("needs_you");
  });

  it("is working while a turn runs, even with an older result", () => {
    expect(taskState({ ...handed, busy: true, result: "Draft one" })).toBe("working");
  });

  it("waits when the bot named someone else to wait for", () => {
    expect(taskState({ ...handed, result: "Asked Priya", waitingFor: "Priya" })).toBe("waiting");
  });

  it("is ready for review once the bot reported and stopped", () => {
    expect(taskState({ ...handed, result: "Booked for Friday" })).toBe("review");
  });

  it("is a suggestion until someone starts it", () => {
    expect(taskState({ ...handed, started: false })).toBe("suggested");
  });

  it("stays done whatever else is true", () => {
    expect(taskState({ ...handed, status: "done", busy: true, waits: 2 })).toBe("done");
  });
});

describe("splitWaitingLine", () => {
  it("takes the last line as what the task waits on", () => {
    expect(
      splitWaitingLine("I emailed the vendor.\n\nWAITING ON: Priya to send the invoice"),
    ).toEqual({
      text: "I emailed the vendor.",
      waitingFor: "Priya to send the invoice",
    });
  });

  it("leaves a reply without the mark alone", () => {
    expect(splitWaitingLine("Done. Waiting on: nothing was needed.\nAll set.")).toEqual({
      text: "Done. Waiting on: nothing was needed.\nAll set.",
      waitingFor: null,
    });
  });
});
