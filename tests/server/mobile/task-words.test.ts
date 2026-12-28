import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { originLine, taskLine } from "../../../apps/web/src/core-plugins/tasks/web/task-inbox";
import type { CodeHandoff } from "../../../apps/web/src/core-plugins/t3code/contract";
import type { Task } from "../../../apps/web/src/core-plugins/tasks/contract";
import { handoffStatusLabels } from "../../../apps/web/src/shared/machines/handoff";
import { askLabels, taskPhaseLabels } from "../../../apps/web/src/shared/task-state";

const WORDS = path.join(
  import.meta.dirname,
  "../../../mobile/android/app/src/test/resources/task-words.json",
);
const UPDATE = process.env.MOBILE_FIXTURES_UPDATE === "1";
const RERUN = "Run pnpm mobile:fixtures to rewrite it, then make TaskInbox.kt say the same words.";

const AT = "2026-11-06T06:30:00.000Z";

function handoff(over: Partial<CodeHandoff>): CodeHandoff {
  return {
    id: "h1",
    title: "Fix the cart total",
    repo: "acme/shop",
    status: "running",
    summary: null,
    question: null,
    threads: [],
    pullRequests: [],
    checks: [],
    github: null,
    worker: "t3",
    workerNote: null,
    bot: { id: "b1", name: "Ops" },
    conversationId: null,
    inTask: true,
    dismissed: false,
    createdAt: AT,
    updatedAt: AT,
    ...over,
  };
}

function task(over: Partial<Task>): Task {
  return {
    id: "t1",
    title: "Book flights",
    description: "To Tokyo\nIn May",
    status: "todo",
    priority: "medium",
    dueAt: null,
    completedAt: null,
    createdAt: AT,
    updatedAt: AT,
    bot: { id: "b1", name: "Ops" },
    conversationId: "7",
    origin: "you",
    phase: "todo",
    ask: null,
    unread: false,
    snoozedUntil: null,
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...over,
  };
}

const ask = (kind: NonNullable<Task["ask"]>["kind"], summary: string) => ({
  kind,
  since: AT,
  summary,
});

const TASKS: Record<string, Task> = {
  "an approval waits": task({
    phase: "running",
    ask: ask("approve", "Approve: send an email"),
    waits: { approvals: 1, questions: 0 },
  }),
  "a question waits": task({
    phase: "running",
    ask: ask("answer", "Which airport?"),
    waits: { approvals: 0, questions: 1 },
  }),
  "the bot hit trouble": task({
    phase: "failed",
    ask: ask("fix", "The site refused the card."),
    trouble: "The site refused the card.",
  }),
  "a to-do is due": task({
    bot: null,
    conversationId: null,
    ask: ask("due", "Due today"),
    dueAt: AT,
  }),
  "an unread report": task({
    phase: "reported",
    unread: true,
    result: "Booked for 12 May.\nSeat 14A.",
  }),
  "a report without a result": task({ phase: "reported" }),
  done: task({ phase: "done", status: "done", result: "All booked." }),
  "coding work is running": task({ phase: "running", code: [handoff({ status: "running" })] }),
  "coding work is being sent": task({ phase: "running", code: [handoff({ status: "starting" })] }),
  "coding work waits to be sent again": task({
    phase: "waiting",
    code: [handoff({ status: "unsent" })],
  }),
  "the bot is working": task({ phase: "running" }),
  "working with no bot": task({ phase: "running", bot: null }),
  "waiting on someone named": task({ phase: "waiting", waitingFor: "the airline" }),
  "waiting on someone": task({ phase: "waiting" }),
  "a watch between looks": task({
    phase: "waiting",
    origin: "watch",
    result: "Two invoices are in.\nBoth paid.",
  }),
  "stopped with an earlier result": task({ phase: "stopped", result: "Half a draft" }),
  "stopped before reporting": task({ phase: "stopped" }),
  "an idea with a reason": task({ origin: "suggestion", conversationId: null }),
  "an idea without a reason": task({
    origin: "suggestion",
    conversationId: null,
    description: "",
  }),
  "to do": task({ bot: null, conversationId: null, description: "\n\n  To Tokyo  \nIn May" }),
  "added by a bot": task({ origin: "bot", conversationId: null }),
  "from a watch you set": task({ origin: "watch", phase: "running" }),
  "started by a schedule": task({ origin: "schedule", phase: "running" }),
};

function wordsOnTheWeb() {
  return {
    tasks: Object.entries(TASKS).map(([about, one]) => ({
      about,
      task: one,
      words: { line: taskLine(one), origin: originLine(one) },
    })),
    phases: Object.fromEntries(
      Object.entries(taskPhaseLabels).map(([phase, { label }]) => [phase, label]),
    ),
    asks: Object.fromEntries(Object.entries(askLabels).map(([kind, { label }]) => [kind, label])),
    handoffs: Object.fromEntries(
      Object.entries(handoffStatusLabels).map(([status, { label }]) => [status, label]),
    ),
  };
}

describe("task words", () => {
  it("are recorded for the Android app, which must say the same", () => {
    const text = `${JSON.stringify(wordsOnTheWeb(), null, 2)}\n`;
    if (UPDATE) {
      fs.writeFileSync(WORDS, text);
      return;
    }
    expect(text, `task-words.json differs from the web client. ${RERUN}`).toBe(
      fs.readFileSync(WORDS, "utf8"),
    );
  });
});
