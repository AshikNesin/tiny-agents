import { describe, expect, it } from "vite-plus/test";
import { splitReply, taskState, type TaskFacts } from "../../../../apps/web/src/shared/task-state";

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

  it("needs the owner when it went wrong before any bot started on it", () => {
    expect(taskState({ ...handed, started: false, trouble: "It could not start." })).toBe(
      "needs_you",
    );
  });

  it("stays done whatever else is true", () => {
    expect(taskState({ ...handed, status: "done", busy: true, waits: 2 })).toBe("done");
  });
});

describe("splitReply", () => {
  it("takes the last line as what the task waits on", () => {
    expect(splitReply("I emailed the vendor.\n\nWAITING ON: Priya to send the invoice")).toEqual({
      text: "I emailed the vendor.",
      waitingFor: "Priya to send the invoice",
      closeProposed: false,
    });
  });

  it("leaves a reply without a mark alone", () => {
    expect(splitReply("Done. Waiting on: nothing was needed.\nAll set.")).toEqual({
      text: "Done. Waiting on: nothing was needed.\nAll set.",
      waitingFor: null,
      closeProposed: false,
    });
  });

  it("takes a last line of READY TO CLOSE as the bot proposing to close", () => {
    expect(splitReply("Renewed the domain until 2028.\n\nREADY TO CLOSE")).toEqual({
      text: "Renewed the domain until 2028.",
      waitingFor: null,
      closeProposed: true,
    });
    expect(splitReply("Ready to close").closeProposed).toBe(false);
  });
});
