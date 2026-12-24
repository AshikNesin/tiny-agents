import { describe, expect, it } from "vite-plus/test";
import {
  botLine,
  groupSummary,
  inboxSections,
  inboxTabs,
  nextStep,
  snoozeChoices,
  needsYouCount,
  originLine,
  taskLine,
} from "../../../apps/web/src/core-plugins/tasks/web/task-inbox";
import { briefOf } from "../../../apps/web/src/core-plugins/tasks/brief";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { Task } from "../../../apps/web/src/core-plugins/tasks/contract";
import { handoff } from "../fakes/handoff";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    description: "",
    status: "in_progress",
    priority: "medium",
    dueAt: null,
    completedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    bot: { id: "b1", name: "Travel" },
    conversationId: "7",
    origin: "you",
    state: "working",
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...overrides,
  };
}

function bot(id: string, overrides: Partial<BotListEntry> = {}): BotListEntry {
  return {
    id,
    conversationId: id,
    name: id,
    description: "",
    modelId: "m",
    lastMessagePreview: null,
    lastActivityAt: "2026-12-01T00:00:00.000Z",
    lastReadAt: null,
    unread: false,
    replying: false,
    approvals: 0,
    questions: 0,
    pinnedAt: null,
    isDefault: false,
    ...overrides,
  };
}

describe("inboxSections", () => {
  it("merges tasks, bots and hand-offs that ask into one list, most urgent section first", () => {
    const sections = inboxSections(
      [
        task("own", { state: "todo", bot: null, conversationId: null, status: "todo" }),
        task("running"),
        task("asks", { state: "needs_you", waits: { approvals: 1, questions: 0 } }),
        task("reported", { state: "review", result: "Booked" }),
        task("parked", { state: "waiting", waitingFor: "Priya" }),
        task("finished", { state: "done", status: "done" }),
      ],
      [bot("quiet"), bot("approver", { approvals: 1 }), bot("typing", { replying: true })],
      [
        handoff("asks", { status: "needs_user", question: "Which branch?" }),
        handoff("in-task", { status: "needs_user", inTask: true }),
        handoff("dismissed", { status: "needs_user", question: "Which Select?", dismissed: true }),
        handoff("working", { status: "running" }),
        handoff("finished", { status: "done" }),
      ],
      null,
    );

    expect(sections.map((section) => [section.label, section.rows.map((row) => row.key)])).toEqual([
      ["Needs you", ["task-asks", "bot-approver", "handoff-asks"]],
      ["Ready for review", ["task-reported"]],
      ["Working", ["task-running", "bot-typing"]],
      ["Waiting", ["task-parked"]],
      ["To do", ["task-own"]],
    ]);
    expect(needsYouCount(sections)).toBe(3);
  });

  it("orders a section newest first, and to-dos by due date with undated ones last", () => {
    const sections = inboxSections(
      [
        task("older", { updatedAt: "2026-12-01T00:00:00.000Z" }),
        task("newer", { updatedAt: "2026-12-02T00:00:00.000Z" }),
        task("undated", { state: "todo", bot: null }),
        task("friday", { state: "todo", bot: null, dueAt: "2026-12-18T00:00:00.000Z" }),
        task("monday", { state: "todo", bot: null, dueAt: "2026-12-14T00:00:00.000Z" }),
      ],
      [],
      [],
      null,
    );

    expect(sections.map((section) => section.rows.map((row) => row.key))).toEqual([
      ["task-newer", "task-older"],
      ["task-monday", "task-friday", "task-undated"],
    ]);
  });

  it("keeps Needs you oldest waiting first, and a row stays put after one of its waits is answered", () => {
    const waitStarts = new Map<string, string>();
    const asks = (id: string, at: string, approvals = 1) =>
      task(id, { state: "needs_you", updatedAt: at, waits: { approvals, questions: 0 } });
    const needsYou = (tasks: Task[], bots: BotListEntry[] = []) =>
      inboxSections(tasks, bots, [], null, waitStarts)[0]!.rows.map((row) => row.key);

    expect(
      needsYou(
        [asks("second", "2026-12-02T00:00:00.000Z"), asks("first", "2026-12-01T00:00:00.000Z")],
        [bot("third", { approvals: 1, lastActivityAt: "2026-12-03T00:00:00.000Z" })],
      ),
    ).toEqual(["task-first", "task-second", "bot-third"]);

    expect(
      needsYou(
        [asks("second", "2026-12-02T00:00:00.000Z"), asks("first", "2026-12-09T00:00:00.000Z")],
        [bot("third", { approvals: 1, lastActivityAt: "2026-12-03T00:00:00.000Z" })],
      ),
    ).toEqual(["task-first", "task-second", "bot-third"]);

    expect(
      needsYou(
        [asks("second", "2026-12-02T00:00:00.000Z")],
        [bot("third", { approvals: 1, lastActivityAt: "2026-12-09T00:00:00.000Z" })],
      ),
    ).toEqual(["task-second", "bot-third"]);
  });

  it("counts nothing as needing you when that section is empty", () => {
    expect(needsYouCount(inboxSections([task("running")], [], [], null))).toBe(0);
  });

  it("asks for a new T3 Code sign-in under Needs you when its sign-in ran out", () => {
    const sections = inboxSections([], [], [], { at: "2026-12-01T00:00:00.000Z" });

    expect(sections.map((section) => [section.label, section.rows.map((row) => row.kind)])).toEqual(
      [["Needs you", ["t3code_sign_in"]]],
    );
    expect(needsYouCount(sections)).toBe(1);
  });
});

describe("taskLine", () => {
  it("says what the owner is asked for", () => {
    expect(taskLine(task("t", { state: "needs_you", waits: { approvals: 1, questions: 2 } }))).toBe(
      "1 approval and 2 questions waiting for you",
    );
  });

  it("shows the trouble when the work broke", () => {
    expect(taskLine(task("t", { state: "needs_you", trouble: "The model failed." }))).toBe(
      "The model failed.",
    );
  });

  it("shows the first line of the result when it is ready for review", () => {
    expect(taskLine(task("t", { state: "review", result: "\nBooked for Friday.\nRef 12" }))).toBe(
      "Booked for Friday.",
    );
  });

  it("names the hand-off T3 Code is working on", () => {
    expect(
      taskLine(
        task("t", {
          code: [
            handoff("h1", { title: "Earlier fix", status: "done" }),
            handoff("h2", { title: "Rework billing", status: "running" }),
          ],
        }),
      ),
    ).toBe("T3 Code: Rework billing");
  });

  it("shows what a hand-off asks, or why it was never sent", () => {
    const asks = handoff("h1", { status: "needs_user", question: "Which branch?\nmain or next" });
    expect(taskLine(task("t", { state: "needs_you", code: [asks] }))).toBe("Which branch?");
    const unsent = handoff("h2", { status: "unsent", summary: "T3 Code is not set up." });
    expect(taskLine(task("t", { state: "needs_you", code: [unsent] }))).toBe(
      "T3 Code is not set up.",
    );
  });

  it("names the bot at work and who the task waits on", () => {
    expect(taskLine(task("t"))).toBe("Travel is working on it");
    expect(taskLine(task("t", { state: "waiting", waitingFor: "Priya" }))).toBe("Waiting on Priya");
  });
});

describe("originLine", () => {
  it("says who or what started the task", () => {
    const from = (origin: Task["origin"]) =>
      originLine(task("t1", { origin, bot: { id: "b1", name: "Travel" } }));
    expect(from("you")).toBe("Started by you");
    expect(from("suggestion")).toBe("Suggested by Travel");
    expect(from("watch")).toBe("A watch you set");
    expect(from("bot")).toBe("Found by a watch");
    expect(from("schedule")).toBe("Started by a schedule");
  });
});

describe("botLine", () => {
  it("says what a bot's own chat waits for", () => {
    expect(botLine(bot("b", { questions: 1 }))).toBe("1 question waiting for you");
    expect(botLine(bot("b", { replying: true }))).toBe("Replying in its chat");
  });

  it("gives a suggestion's reason, or who suggested it when there is none", () => {
    const suggestion = task("s", { state: "suggested", description: "It expires on Friday" });
    expect(taskLine(suggestion)).toBe("It expires on Friday");
    expect(taskLine({ ...suggestion, description: "" })).toBe("Suggested by Travel");
  });

  it("briefs what finished in the last day and what is open, and says nothing when idle", () => {
    const now = new Date("2026-12-02T12:00:00.000Z").getTime();
    const done = (id: string, completedAt: string, overrides: Partial<Task> = {}) =>
      task(id, { state: "done", status: "done", completedAt, ...overrides });
    expect(
      briefOf(
        [
          done("a", "2026-12-02T09:00:00.000Z"),
          done("b", "2026-12-01T13:00:00.000Z"),
          done("old", "2026-11-30T09:00:00.000Z"),
          done("mine", "2026-12-02T09:00:00.000Z", { bot: null }),
          task("n", { state: "needs_you" }),
          task("s1", { state: "suggested" }),
          task("s2", { state: "suggested" }),
          task("w", { state: "working" }),
        ],
        now,
      ),
    ).toBe("2 finished in the last day · 1 needs you · 2 suggested");
    expect(
      briefOf([task("n1", { state: "needs_you" }), task("n2", { state: "needs_you" })], now),
    ).toBe("2 need you");
    expect(briefOf([task("w", { state: "working" })], now)).toBe("");
  });

  it("briefs watches apart from work that waits on someone else", () => {
    const now = new Date("2026-12-02T12:00:00.000Z").getTime();
    const watch = (id: string) =>
      task(id, { origin: "watch", state: "waiting", waitingFor: "its next look" });
    expect(
      briefOf([watch("a"), watch("b"), task("p", { state: "waiting", waitingFor: "Priya" })], now),
    ).toBe("1 waiting on someone else · 2 watches");
    expect(briefOf([watch("a")], now)).toBe("1 watch");
  });
});

describe("inboxTabs", () => {
  const NOON = new Date("2026-12-02T12:00:00.000Z").getTime();
  const sections = () =>
    inboxSections(
      [
        task("ask", { state: "needs_you", waits: { approvals: 1, questions: 0 } }),
        task("read", { state: "review", result: "Booked" }),
        task("idea", { state: "suggested", conversationId: null }),
        task("mine", { state: "todo", status: "todo", bot: null, conversationId: null }),
        task("busy", { state: "working" }),
        task("held", { state: "waiting", waitingFor: "the bank" }),
        task("old", { state: "done", status: "done" }),
      ],
      [],
      [],
      null,
    );
  const keys = (groups: { key: string; rows: { key: string }[] }[]) =>
    groups.map((group) => [group.key, group.rows.map((row) => row.key)]);

  it("keeps what waits on the owner apart from what is running", () => {
    const tabs = inboxTabs(sections(), {}, NOON);
    expect(keys(tabs.needs_you)).toEqual([
      ["needs_you", ["task-ask"]],
      ["review", ["task-read"]],
      ["suggested", ["task-idea"]],
      ["todo", ["task-mine"]],
    ]);
    expect(keys(tabs.in_progress)).toEqual([
      ["working", ["task-busy"]],
      ["waiting", ["task-held"]],
    ]);
    expect(tabs.needs_you[0]?.label).toBe("Blocked on you");
  });

  it("moves a snoozed item to In progress until its time, soonest back first", () => {
    const tabs = inboxTabs(
      sections(),
      { "task-read": NOON + 2 * 60_000, "task-ask": NOON + 60_000, "task-mine": NOON - 1 },
      NOON,
    );
    expect(keys(tabs.needs_you)).toEqual([
      ["suggested", ["task-idea"]],
      ["todo", ["task-mine"]],
    ]);
    expect(keys(tabs.in_progress).at(-1)).toEqual(["snoozed", ["task-ask", "task-read"]]);
  });

  it("puts urgent and high work first in a group and leaves the rest in order", () => {
    const review = (id: string, priority: Task["priority"], updatedAt: string) =>
      task(id, { state: "review", result: "ok", priority, updatedAt });
    const tabs = inboxTabs(
      inboxSections(
        [
          review("newest", "medium", "2026-12-04T00:00:00.000Z"),
          review("high", "high", "2026-12-03T00:00:00.000Z"),
          review("low", "low", "2026-12-02T00:00:00.000Z"),
          review("urgent", "urgent", "2026-12-01T00:00:00.000Z"),
        ],
        [],
        [],
        null,
      ),
      {},
      NOON,
    );
    expect(tabs.needs_you[0]?.rows.map((row) => row.key)).toEqual([
      "task-urgent",
      "task-high",
      "task-newest",
      "task-low",
    ]);
  });
});

describe("nextStep", () => {
  const row = (overrides: Partial<Task>) =>
    ({ kind: "task", key: "task-t", at: "", task: task("t", overrides) }) as const;

  it("recommends the one move that closes the item, or opening it when there is none", () => {
    expect(nextStep(row({ state: "suggested" }))).toEqual({ step: "start", label: "Start" });
    expect(nextStep(row({ state: "review", closeProposed: true }))).toEqual({
      step: "done",
      label: "Mark done",
    });
    expect(nextStep(row({ state: "review" }))).toEqual({ step: "open", label: "Open" });
    expect(nextStep(row({ state: "needs_you" }))).toEqual({ step: "open", label: "Open" });
  });
});

describe("groupSummary", () => {
  it("names the first three items of a folded group and counts the rest", () => {
    const rows = ["Pay rent", "Call mum", "Book a table", "Renew visa", "Buy milk"].map(
      (title) => ({ kind: "task", key: title, at: "", task: task("t", { title }) }) as const,
    );
    expect(groupSummary(rows)).toBe("Pay rent · Call mum · Book a table · and 2 more");
    expect(groupSummary(rows.slice(0, 2))).toBe("Pay rent · Call mum");
  });
});

describe("snoozeChoices", () => {
  const local = (date: Date) => [
    date.getFullYear(),
    date.getMonth() + 1,
    date.getDate(),
    date.getHours(),
    date.getMinutes(),
  ];

  it("offers an hour, this evening, tomorrow morning and Monday morning", () => {
    const wednesdayMorning = new Date(2026, 11, 2, 10, 30);
    expect(
      snoozeChoices(wednesdayMorning).map((choice) => [choice.label, local(choice.until)]),
    ).toEqual([
      ["In an hour", [2026, 12, 2, 11, 30]],
      ["This evening", [2026, 12, 2, 18, 0]],
      ["Tomorrow", [2026, 12, 3, 9, 0]],
      ["Next week", [2026, 12, 7, 9, 0]],
    ]);
  });

  it("drops this evening once it is evening, and on a Monday next week is the Monday after", () => {
    const mondayEvening = new Date(2026, 11, 7, 19, 0);
    expect(
      snoozeChoices(mondayEvening).map((choice) => [choice.label, local(choice.until)]),
    ).toEqual([
      ["In an hour", [2026, 12, 7, 20, 0]],
      ["Tomorrow", [2026, 12, 8, 9, 0]],
      ["Next week", [2026, 12, 14, 9, 0]],
    ]);
  });
});
