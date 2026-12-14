import { describe, expect, it } from "vite-plus/test";
import {
  botLine,
  inboxSections,
  needsYouCount,
  originLine,
  reviewLine,
  taskLine,
} from "@/lib/task-inbox";
import { briefOf } from "../../../apps/web/src/shared/brief";
import type { ThreadSummary } from "@/lib/code/api";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { FindingView, PullReviewView } from "../../../apps/web/src/shared/api/reviews";
import type { Task } from "../../../apps/web/src/shared/api/tasks";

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
    codeEngine: "auto",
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
    projectId: null,
    ...overrides,
  };
}

const thread = (id: string, extra: Partial<ThreadSummary> = {}): ThreadSummary => ({
  id,
  instanceId: "fake",
  kind: "fake",
  nativeId: id,
  title: id,
  cwd: null,
  model: null,
  parentId: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  working: false,
  archived: false,
  cursor: 0,
  ...extra,
});

const finding = (id: string, state: FindingView["state"]): FindingView => ({
  id,
  severity: "bug",
  title: id,
  body: "",
  path: "a.ts",
  line: 1,
  state,
});

function review(id: string, overrides: Partial<PullReviewView> = {}): PullReviewView {
  return {
    id,
    key: `acme/site#12`,
    projectId: "p1",
    repo: "acme/site",
    number: 12,
    url: "https://example.test/acme/site/pull/12",
    title: id,
    author: "priya",
    headRef: "fix",
    baseRef: "main",
    headSha: "abc",
    fromFork: false,
    mine: false,
    reviewedSha: null,
    threadId: null,
    codingThreadId: null,
    worktreeThreadId: null,
    assistant: null,
    archived: false,
    updatedAt: "2026-12-01T00:00:00.000Z",
    brief: null,
    reviewing: false,
    findings: [],
    ...overrides,
  };
}

describe("inboxSections", () => {
  it("merges tasks, bots and code threads into one list, most urgent section first", () => {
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
        thread("pr", { status: { group: "needs-you", reason: "asks you" } }),
        thread("merged", { status: { group: "done", reason: "merged" } }),
      ],
      [],
    );

    expect(sections.map((section) => [section.label, section.rows.map((row) => row.key)])).toEqual([
      ["Needs you", ["task-asks", "bot-approver", "thread-pr"]],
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
      [],
    );

    expect(sections.map((section) => section.rows.map((row) => row.key))).toEqual([
      ["task-newer", "task-older"],
      ["task-monday", "task-friday", "task-undated"],
    ]);
  });

  it("counts nothing as needing you when that section is empty", () => {
    expect(needsYouCount(inboxSections([task("running")], [], [], []))).toBe(0);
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

  it("names the code run while one is going", () => {
    expect(
      taskLine(
        task("t", {
          code: [
            { threadId: "pi:1", title: "Earlier fix", running: false, attention: null },
            { threadId: "t3code:2", title: "Rework billing", running: true, attention: null },
          ],
        }),
      ),
    ).toBe("Coding: Rework billing");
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

  it("lists open pull request reviews, and leaves archived ones out", () => {
    const sections = inboxSections(
      [],
      [],
      [],
      [review("ready"), review("reading", { reviewing: true }), review("old", { archived: true })],
    );

    expect(sections.map((section) => [section.label, section.rows.map((row) => row.key)])).toEqual([
      ["Ready for review", ["review-ready"]],
      ["Working", ["review-reading"]],
    ]);
  });

  it("says what a review found and whose pull request it is", () => {
    expect(reviewLine(review("r"))).toBe("acme/site#12 by priya");
    expect(reviewLine(review("r", { reviewing: true }))).toBe("Reading acme/site#12 by priya");
    expect(
      reviewLine(
        review("r", {
          findings: [finding("a", "open"), finding("b", "open"), finding("c", "dismissed")],
        }),
      ),
    ).toBe("2 findings to look at · acme/site#12 by priya");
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
