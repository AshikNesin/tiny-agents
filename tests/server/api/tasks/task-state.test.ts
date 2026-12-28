import { describe, expect, it } from "vite-plus/test";
import {
  chatAsk,
  isQueued,
  routineTroubleAsks,
  signInAsk,
  taskAsk,
  taskPhase,
  type HandoffFacts,
  type TaskFacts,
} from "../../../../apps/web/src/shared/task-state";

const UPDATED = new Date("2026-12-28T08:00:00.000Z");
const ASKED = new Date("2026-12-28T09:15:00.000Z");
const DAY_ENDS = new Date("2026-12-28T23:59:59.999Z");

const handed: TaskFacts = {
  status: "in_progress",
  botId: "b1",
  conversationId: "7",
  busy: false,
  waits: { approvals: 0, questions: 0, since: null, first: null },
  code: [],
  trouble: null,
  waitingFor: null,
  result: null,
  stoppedAt: null,
  dueAt: null,
  updatedAt: UPDATED,
};

const todo: TaskFacts = { ...handed, status: "todo", botId: null, conversationId: null };

function handoff(over: Partial<HandoffFacts>): HandoffFacts {
  return {
    status: "running",
    dismissed: false,
    title: "Fix the cart total",
    question: null,
    summary: null,
    updatedAt: ASKED,
    givenUp: false,
    ...over,
  };
}

const cases: { name: string; task: TaskFacts; phase: string; ask: unknown }[] = [
  {
    name: "a pending approval asks to approve, named by its tool",
    task: {
      ...handed,
      waits: { approvals: 1, questions: 0, since: ASKED, first: "send an email" },
    },
    phase: "running",
    ask: { kind: "approve", since: ASKED, summary: "Approve: send an email" },
  },
  {
    name: "two pending approvals ask to approve, counted",
    task: {
      ...handed,
      waits: { approvals: 2, questions: 0, since: ASKED, first: "send an email" },
    },
    phase: "running",
    ask: { kind: "approve", since: ASKED, summary: "2 approvals waiting for you" },
  },
  {
    name: "a pending question asks for an answer, in its own words",
    task: {
      ...handed,
      waits: { approvals: 0, questions: 1, since: ASKED, first: "Which airport?" },
    },
    phase: "running",
    ask: { kind: "answer", since: ASKED, summary: "Which airport?" },
  },
  {
    name: "a code hand-off asking the owner asks for an answer",
    task: {
      ...handed,
      result: "Sent it to T3 Code",
      code: [handoff({ status: "needs_user", question: "Keep the old API?\nIt is used by…" })],
    },
    phase: "running",
    ask: { kind: "answer", since: ASKED, summary: "Keep the old API?" },
  },
  {
    name: "a hand-off the owner dismissed asks nothing",
    task: {
      ...handed,
      result: "Sent it to T3 Code",
      code: [handoff({ status: "needs_user", dismissed: true })],
    },
    phase: "reported",
    ask: null,
  },
  {
    name: "a failed turn asks for a fix",
    task: { ...handed, trouble: "The model failed.\nRate limited." },
    phase: "failed",
    ask: { kind: "fix", since: UPDATED, summary: "The model failed." },
  },
  {
    name: "a schedule's trouble task, never started, asks for a fix",
    task: { ...handed, conversationId: null, trouble: "Paused after 3 runs in a row went wrong." },
    phase: "failed",
    ask: { kind: "fix", since: UPDATED, summary: "Paused after 3 runs in a row went wrong." },
  },
  {
    name: "an unsent hand-off past its retry window asks for a fix",
    task: {
      ...handed,
      result: "Asked T3 Code",
      code: [handoff({ status: "unsent", summary: "T3 Code is offline.", givenUp: true })],
    },
    phase: "reported",
    ask: { kind: "fix", since: ASKED, summary: "T3 Code is offline." },
  },
  {
    name: "an unsent hand-off the app will send again asks nothing and waits",
    task: { ...handed, result: "Asked T3 Code", code: [handoff({ status: "unsent" })] },
    phase: "waiting",
    ask: null,
  },
  {
    name: "the owner's own to-do due today asks to be done",
    task: { ...todo, dueAt: new Date("2026-12-28T17:00:00.000Z") },
    phase: "todo",
    ask: {
      kind: "due",
      since: new Date("2026-12-28T17:00:00.000Z"),
      summary: "Due today",
    },
  },
  {
    name: "the owner's own to-do due yesterday is overdue",
    task: { ...todo, dueAt: new Date("2026-12-27T17:00:00.000Z") },
    phase: "todo",
    ask: {
      kind: "due",
      since: new Date("2026-12-27T17:00:00.000Z"),
      summary: "Overdue",
    },
  },
  {
    name: "the owner's own to-do due tomorrow asks nothing",
    task: { ...todo, dueAt: new Date("2026-12-29T09:00:00.000Z") },
    phase: "todo",
    ask: null,
  },
  {
    name: "a to-do with no date asks nothing",
    task: todo,
    phase: "todo",
    ask: null,
  },
  {
    name: "a to-do a bot added, though due today, asks nothing",
    task: { ...todo, botId: "b1", dueAt: new Date("2026-12-28T17:00:00.000Z") },
    phase: "todo",
    ask: null,
  },
  {
    name: "a bot's suggestion nobody started asks nothing",
    task: { ...handed, status: "todo", conversationId: null },
    phase: "todo",
    ask: null,
  },
  {
    name: "a result from a bot is a report, not an ask",
    task: { ...handed, result: "Booked for Friday" },
    phase: "reported",
    ask: null,
  },
  {
    name: "a turn the owner stopped is stopped, not an ask",
    task: { ...handed, result: "Half a draft", stoppedAt: ASKED },
    phase: "stopped",
    ask: null,
  },
  {
    name: "a bot naming someone else to wait for is waiting",
    task: { ...handed, result: "Asked Priya", waitingFor: "Priya" },
    phase: "waiting",
    ask: null,
  },
  {
    name: "a busy turn is running even with an older result",
    task: { ...handed, busy: true, result: "Draft one" },
    phase: "running",
    ask: null,
  },
  {
    name: "coding work that runs keeps the task running",
    task: { ...handed, result: "Draft", code: [handoff({ status: "stopping" })] },
    phase: "running",
    ask: null,
  },
  {
    name: "a done task asks nothing whatever else is true",
    task: {
      ...handed,
      status: "done",
      trouble: "Old trouble",
      waits: { approvals: 1, questions: 1, since: ASKED, first: "send an email" },
    },
    phase: "done",
    ask: null,
  },
];

describe("taskPhase and taskAsk", () => {
  it.each(cases)("$name", ({ task, phase, ask }) => {
    expect(taskPhase(task)).toBe(phase);
    expect(taskAsk(task, DAY_ENDS)).toEqual(ask);
  });
});

describe("asks outside a task", () => {
  it("a bot's own chat asks only while an approval or question waits there", () => {
    expect(
      chatAsk({ approvals: 0, questions: 1, since: ASKED, first: "Which repo?" }, UPDATED),
    ).toEqual({ kind: "answer", since: ASKED, summary: "Which repo?" });
    expect(chatAsk({ approvals: 0, questions: 0, since: null, first: null }, UPDATED)).toBeNull();
  });

  it("the T3 Code sign-in asks once coding has stopped for it, not while it warns", () => {
    expect(
      signInAsk(
        { ready: false, problem: "sign_in", detail: "The T3 Code sign-in ended on 2026-12-27." },
        ASKED,
      ),
    ).toEqual({
      kind: "sign_in",
      since: ASKED,
      summary: "The T3 Code sign-in ended on 2026-12-27.",
    });
    expect(
      signInAsk({ ready: true, problem: "sign_in", detail: "It ends on 2026-12-30." }, ASKED),
    ).toBeNull();
    expect(signInAsk({ ready: false, problem: "unreachable", detail: null }, ASKED)).toBeNull();
  });

  it("a schedule asks at two failures in a row, a pause, or a run that needs the owner", () => {
    expect(routineTroubleAsks({ status: "failed", streak: 1, paused: false })).toBe(false);
    expect(routineTroubleAsks({ status: "failed", streak: 2, paused: false })).toBe(true);
    expect(routineTroubleAsks({ status: "needs_you", streak: 1, paused: false })).toBe(true);
    expect(routineTroubleAsks({ status: "failed", streak: 1, paused: true })).toBe(true);
  });

  it("an ask is queued until it is snoozed", () => {
    const ask = { kind: "approve", since: ASKED, summary: "Approve: send an email" };
    expect(isQueued({ ask, snoozedUntil: null })).toBe(true);
    expect(isQueued({ ask, snoozedUntil: "2026-12-29T09:00:00.000Z" })).toBe(false);
    expect(isQueued({ ask: null, snoozedUntil: null })).toBe(false);
  });
});
