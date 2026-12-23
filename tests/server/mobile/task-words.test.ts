import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { originLine, taskLine } from "../../../apps/web/src/core-plugins/tasks/web/task-inbox";
import type { CodeHandoff } from "../../../apps/web/src/core-plugins/t3code/contract";
import type { Task } from "../../../apps/web/src/core-plugins/tasks/contract";
import { handoffStatusLabels } from "../../../apps/web/src/shared/machines/handoff";
import { taskStateLabels } from "../../../apps/web/src/shared/task-state";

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
    state: "todo",
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...over,
  };
}

const asking = handoff({ status: "needs_user" });

const TASKS: Record<string, Task> = {
  "approvals and a question wait": task({
    state: "needs_you",
    waits: { approvals: 2, questions: 1 },
  }),
  "one question waits": task({ state: "needs_you", waits: { approvals: 0, questions: 1 } }),
  "the bot hit trouble": task({ state: "needs_you", trouble: "The site refused the card." }),
  "coding work asks a question": task({
    state: "needs_you",
    code: [{ ...asking, question: "\n  Which branch should it use?  \nmain or release" }],
  }),
  "coding work needs you without a question": task({ state: "needs_you", code: [asking] }),
  "coding work was not sent, and says why": task({
    state: "needs_you",
    code: [
      { ...asking, id: "h0", dismissed: true, question: "Old question" },
      handoff({ status: "unsent", summary: "T3 Code is signed out.\nSign in again." }),
    ],
  }),
  "coding work was not sent": task({ state: "needs_you", code: [handoff({ status: "unsent" })] }),
  "needs you with nothing to say": task({ state: "needs_you" }),
  "ready for review with a result": task({
    state: "review",
    result: "Booked for 12 May.\nSeat 14A.",
  }),
  "ready for review without a result": task({ state: "review" }),
  done: task({ state: "done", status: "done", result: "All booked." }),
  "coding work is running": task({ state: "working", code: [handoff({ status: "running" })] }),
  "coding work is being sent": task({ state: "working", code: [handoff({ status: "starting" })] }),
  "the bot is working": task({ state: "working" }),
  "working with no bot": task({ state: "working", bot: null }),
  "waiting on someone named": task({ state: "waiting", waitingFor: "the airline" }),
  "waiting on someone": task({ state: "waiting" }),
  "suggested with a reason": task({ state: "suggested", origin: "suggestion" }),
  "suggested without a reason": task({ state: "suggested", origin: "suggestion", description: "" }),
  "suggested with no bot": task({
    state: "suggested",
    origin: "suggestion",
    description: "",
    bot: null,
  }),
  "to do": task({ description: "\n\n  To Tokyo  \nIn May" }),
  "from a watch you set": task({ origin: "watch" }),
  "found by a watch": task({ origin: "bot" }),
  "started by a schedule": task({ origin: "schedule" }),
};

function wordsOnTheWeb() {
  return {
    tasks: Object.entries(TASKS).map(([about, one]) => ({
      about,
      task: one,
      words: { line: taskLine(one), origin: originLine(one) },
    })),
    states: Object.fromEntries(
      Object.entries(taskStateLabels).map(([state, { label }]) => [state, label]),
    ),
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
