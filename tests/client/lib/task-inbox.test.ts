import { describe, expect, it } from "vite-plus/test";
import {
  groupSummary,
  homeLists,
  nextWake,
  originLine,
  snoozeChoices,
  taskLine,
} from "../../../apps/web/src/core-plugins/tasks/web/task-inbox";
import { briefOf } from "../../../apps/web/src/core-plugins/tasks/brief";
import type { AskKind } from "../../../apps/web/src/shared/task-state";
import type { OutsideAsk, Task, TaskHome } from "../../../apps/web/src/core-plugins/tasks/contract";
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
    phase: "running",
    ask: null,
    unread: false,
    snoozedUntil: null,
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...overrides,
  };
}

const ask = (kind: AskKind, since: string, summary = "Needs you") => ({ kind, since, summary });

const chat = (botId: string, since: string, snoozedUntil: string | null = null): OutsideAsk => ({
  key: `chat:${botId}`,
  kind: "chat",
  title: botId,
  bot: { id: botId, name: botId },
  ask: ask("approve", since),
  snoozedUntil,
});

const home = (tasks: Task[], asks: OutsideAsk[] = []): TaskHome => ({ tasks, asks, needsYou: 0 });
const ids = (tasks: Task[]) => tasks.map((row) => row.id);
const keys = (items: { key: string }[]) => items.map((item) => item.key);

describe("homeLists", () => {
  it("queues every open ask oldest first, from tasks and from outside them", () => {
    const lists = homeLists(
      home(
        [
          task("late", { ask: ask("fix", "2026-12-03T00:00:00.000Z") }),
          task("early", { ask: ask("approve", "2026-12-01T00:00:00.000Z") }),
          task("busy"),
        ],
        [chat("b2", "2026-12-02T00:00:00.000Z")],
      ),
    );
    expect(keys(lists.queue)).toEqual(["task:early", "chat:b2", "task:late"]);
    expect(ids(lists.running)).toEqual(["busy"]);
  });

  it("moves a snoozed ask to Later, soonest back first, and keeps its task out of Activity", () => {
    const lists = homeLists(
      home(
        [
          task("a", {
            ask: ask("fix", "2026-12-01T00:00:00.000Z"),
            snoozedUntil: "2026-12-05T09:00:00.000Z",
          }),
        ],
        [chat("b2", "2026-12-01T00:00:00.000Z", "2026-12-04T09:00:00.000Z")],
      ),
    );
    expect(lists.queue).toEqual([]);
    expect(keys(lists.later)).toEqual(["chat:b2", "task:a"]);
    expect([...lists.updates, ...lists.running]).toEqual([]);
  });

  it("sorts work into updates, running, ideas, done and to-dos", () => {
    const lists = homeLists(
      home([
        task("read", { phase: "reported", result: "Done", updatedAt: "2026-12-03T00:00:00.000Z" }),
        task("fresh", { phase: "reported", result: "New", unread: true }),
        task("watching", { origin: "watch", phase: "waiting" }),
        task("stopped", { phase: "stopped" }),
        task("idea", { phase: "todo", origin: "suggestion", conversationId: null }),
        task("added", { phase: "todo", origin: "bot", conversationId: null }),
        task("mine", { phase: "todo", bot: null, conversationId: null }),
        task("old", { phase: "done", status: "done", completedAt: "2026-12-01T00:00:00.000Z" }),
        task("new", { phase: "done", status: "done", completedAt: "2026-12-02T00:00:00.000Z" }),
      ]),
    );
    expect(ids(lists.updates)).toEqual(["fresh", "read"]);
    expect(ids(lists.running)).toEqual(["watching", "stopped"]);
    expect(ids(lists.ideas)).toEqual(["idea"]);
    expect(ids(lists.done)).toEqual(["new", "old"]);
    expect(ids(lists.todos)).toEqual(["added", "mine"]);
  });

  it("orders to-dos by due date with undated ones last", () => {
    const todo = (id: string, dueAt: string | null) =>
      task(id, { phase: "todo", bot: null, conversationId: null, dueAt });
    const lists = homeLists(
      home([
        todo("none", null),
        todo("later", "2026-12-09T00:00:00.000Z"),
        todo("soon", "2026-12-02T00:00:00.000Z"),
      ]),
    );
    expect(ids(lists.todos)).toEqual(["soon", "later", "none"]);
  });

  it("shows one bot's asks and work when a bot is picked", () => {
    const lists = homeLists(
      home(
        [
          task("travel", { ask: ask("fix", "2026-12-01T00:00:00.000Z") }),
          task("books", { bot: { id: "b2", name: "Books" } }),
        ],
        [chat("b2", "2026-12-01T00:00:00.000Z")],
      ),
      "b2",
    );
    expect(keys(lists.queue)).toEqual(["chat:b2"]);
    expect(ids(lists.running)).toEqual(["books"]);
  });
});

describe("nextWake", () => {
  it("counts down to the soonest snooze, and to nothing when none is set", () => {
    const now = new Date("2026-12-01T09:00:00.000Z").getTime();
    expect(
      nextWake(
        home(
          [task("a", { snoozedUntil: "2026-12-01T11:00:00.000Z" })],
          [chat("b2", "2026-12-01T00:00:00.000Z", "2026-12-01T10:00:00.000Z")],
        ),
        now,
      ),
    ).toBe(3_600_000);
    expect(nextWake(home([task("a")]), now)).toBeNull();
  });
});

describe("taskLine", () => {
  it("says what the owner is asked for", () => {
    expect(
      taskLine(task("t", { ask: ask("approve", "2026-12-01T00:00:00.000Z", "Approve: pay") })),
    ).toBe("Approve: pay");
  });

  it("shows the trouble when the work broke", () => {
    expect(taskLine(task("t", { phase: "failed", trouble: "The model failed.\nmore" }))).toBe(
      "The model failed.",
    );
  });

  it("shows the first line of the result when there is an update", () => {
    expect(taskLine(task("t", { phase: "reported", result: "\nBooked for Friday.\nRef 12" }))).toBe(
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

  it("says a hand-off not sent yet will be tried again", () => {
    const unsent = handoff("h2", { status: "unsent" });
    expect(taskLine(task("t", { phase: "waiting", code: [unsent] }))).toBe(
      "Waiting for T3 Code to answer again",
    );
  });

  it("names the bot at work, who the task waits on, and a stop the owner made", () => {
    expect(taskLine(task("t"))).toBe("Travel is working on it");
    expect(taskLine(task("t", { phase: "waiting", waitingFor: "Priya" }))).toBe("Waiting on Priya");
    expect(taskLine(task("t", { phase: "stopped" }))).toBe("Stopped. Reply to carry on.");
  });

  it("gives an idea's reason, or who suggested it when there is none", () => {
    const idea = task("s", {
      phase: "todo",
      origin: "suggestion",
      description: "It expires on Friday",
    });
    expect(taskLine(idea)).toBe("It expires on Friday");
    expect(taskLine({ ...idea, description: "" })).toBe("Suggested by Travel");
  });
});

describe("originLine", () => {
  it("says who or what started the task", () => {
    const from = (origin: Task["origin"]) => originLine(task("t1", { origin }));
    expect(from("you")).toBe("Started by you");
    expect(from("suggestion")).toBe("Suggested by Travel");
    expect(from("watch")).toBe("A watch you set");
    expect(from("bot")).toBe("Added by Travel");
    expect(from("schedule")).toBe("Started by a schedule");
  });
});

describe("briefOf", () => {
  it("briefs what finished in the last day and what is open, and says nothing when idle", () => {
    const now = new Date("2026-12-02T12:00:00.000Z").getTime();
    const done = (id: string, completedAt: string, overrides: Partial<Task> = {}) =>
      task(id, { phase: "done", status: "done", completedAt, ...overrides });
    expect(
      briefOf(
        [
          done("a", "2026-12-02T09:00:00.000Z"),
          done("b", "2026-12-01T13:00:00.000Z"),
          done("old", "2026-11-30T09:00:00.000Z"),
          done("mine", "2026-12-02T09:00:00.000Z", { bot: null }),
          task("u", { phase: "reported", unread: true }),
          task("s1", { phase: "todo", origin: "suggestion" }),
          task("s2", { phase: "todo", origin: "suggestion" }),
          task("w"),
        ],
        1,
        now,
      ),
    ).toBe("2 finished in the last day · 1 needs you · 1 new update · 2 ideas from your bots");
    expect(briefOf([], 2, now)).toBe("2 need you");
    expect(briefOf([task("w")], 0, now)).toBe("");
  });

  it("briefs watches apart from work that waits on someone else", () => {
    const now = new Date("2026-12-02T12:00:00.000Z").getTime();
    const watch = (id: string) => task(id, { origin: "watch", phase: "waiting" });
    expect(
      briefOf(
        [watch("a"), watch("b"), task("p", { phase: "waiting", waitingFor: "Priya" })],
        0,
        now,
      ),
    ).toBe("1 waiting on someone else · 2 watches");
    expect(briefOf([watch("a")], 0, now)).toBe("1 watch");
  });
});

describe("groupSummary", () => {
  it("names the first three items of a folded group and counts the rest", () => {
    const titles = ["Pay rent", "Call mum", "Book a table", "Renew visa", "Buy milk"];
    expect(groupSummary(titles)).toBe("Pay rent · Call mum · Book a table · and 2 more");
    expect(groupSummary(titles.slice(0, 2))).toBe("Pay rent · Call mum");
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
