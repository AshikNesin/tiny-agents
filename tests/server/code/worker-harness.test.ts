import { describe, expect, it } from "vite-plus/test";
import type {
  CodeWorker,
  InstanceEvent,
  WorkerStart,
  WorkerStatus,
} from "@tiny-agents/code/contracts";
import { capabilityProblems, memoryIndex, testHost } from "@tiny-agents/code/testing";
import { workerProblems } from "../../../packages/code/src/contracts/worker";
import { createWorkerHarness } from "../../../packages/code/src/server/worker-harness";
import { describeTurnOutcomeRule, type TurnCase } from "./turn-outcome-conformance";

const WORK = {
  binding: "acme/api",
  repo: "acme/api",
  branch: "ta/fix-parse-date",
  baseRef: "main",
  title: "Fix parseDate",
};

interface Script {
  status: WorkerStatus;
  summary: string;
  problem?: string;
  refused?: string;
}

function fakeWorker(script: Script, options: { cancel?: boolean } = {}) {
  const calls: Array<[string, ...unknown[]]> = [];
  const worker: CodeWorker = {
    id: "fake",
    label: "Fake",
    capabilities: { cancel: options.cancel !== false, steer: true, idempotentStart: false },
    binding: { label: "Fake project", hint: "The project's id at Fake." },
    problem: () => script.problem,
    async check() {
      calls.push(["check"]);
      return script.refused;
    },
    async start(input: WorkerStart) {
      calls.push(["start", input]);
      return { ref: "R-1", url: "https://fake.test/threads/R-1" };
    },
    async send(ref, message, sendOptions) {
      calls.push(["send", ref, message, sendOptions]);
    },
    async status(ref) {
      calls.push(["status", ref]);
      return script.status;
    },
    async result(ref) {
      calls.push(["result", ref]);
      return { summary: script.summary };
    },
    ...(options.cancel === false
      ? {}
      : {
          async cancel(ref: string) {
            calls.push(["cancel", ref]);
          },
        }),
  };
  return { worker, calls };
}

function setup(script: Script, options: { cancel?: boolean } = {}) {
  let now = Date.parse("2026-12-12T10:00:00Z");
  const index = memoryIndex();
  const host = testHost({ index, now: () => new Date(now) });
  const { worker, calls } = fakeWorker(script, options);
  const harness = createWorkerHarness({ worker, host, pollMs: 3_600_000, settleMs: 20_000 });
  const events: InstanceEvent[] = [];
  harness.subscribe((event) => events.push(event));
  return {
    harness,
    worker,
    calls,
    events,
    index,
    script,
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe("a five-verb worker shown as a Code harness", () => {
  it("declares only what it can do", () => {
    const { harness, worker } = setup({ status: { state: "running" }, summary: "" });
    expect(workerProblems(worker)).toEqual([]);
    expect(capabilityProblems(harness)).toEqual([]);
    expect(harness.capabilities().settings.modelSwitch).toBe(false);
    expect(harness.updateSettings).toBeUndefined();
    expect(harness.remote?.binding).toEqual({
      label: "Fake project",
      hint: "The project's id at Fake.",
    });
  });

  it("offers a model picker when the worker lists models and can switch one, and switches it", async () => {
    const t = setup({ status: { state: "running" }, summary: "" });
    const configured: Array<[string, { model: string }]> = [];
    const worker: CodeWorker = {
      ...t.worker,
      async models() {
        return [{ id: "claudeAgent/claude-opus-5-5", label: "Claude: Claude Opus 5.5" }];
      },
      async configure(ref, change) {
        configured.push([ref, change]);
      },
    };
    const harness = createWorkerHarness({ worker, host: testHost({ index: t.index }) });
    expect(workerProblems(worker)).toEqual([]);
    expect(capabilityProblems(harness)).toEqual([]);
    expect(harness.capabilities().settings.modelSwitch).toBe(true);

    const { nativeId } = await harness.createThread({
      message: "Fix the null check",
      work: WORK,
      model: "claudeAgent/claude-sonnet-5-5",
    });
    expect((await harness.getThread(nativeId)).settings.model).toBe(
      "claudeAgent/claude-sonnet-5-5",
    );
    expect(
      await harness.updateSettings!(nativeId, { model: "claudeAgent/claude-opus-5-5" }),
    ).toEqual({ model: "claudeAgent/claude-opus-5-5", effort: null, permissionMode: null });
    expect(configured).toEqual([["R-1", { model: "claudeAgent/claude-opus-5-5" }]]);
    expect((await harness.getThread(nativeId)).settings.model).toBe("claudeAgent/claude-opus-5-5");
    await expect(harness.updateSettings!(nativeId, { model: null })).rejects.toThrow(
      "Pick a model: Fake cannot go back to its default.",
    );
    expect(configured).toHaveLength(1);
  });

  it("starts the work with the place the app chose and the thread's id as the key", async () => {
    const { harness, calls, index } = setup({ status: { state: "running" }, summary: "" });
    const { nativeId } = await harness.createThread({ message: "Fix the null check", work: WORK });
    expect(calls).toEqual([["start", { key: nativeId, ...WORK, brief: "Fix the null check" }]]);
    const [row] = await index.list("fake");
    expect(row).toMatchObject({ title: "Fix parseDate", cwd: "acme/api" });
    const [thread] = await harness.listThreads("active");
    expect(thread).toMatchObject({
      working: true,
      externalUrl: "https://fake.test/threads/R-1",
    });
  });

  it("refuses a thread outside a project", async () => {
    const { harness } = setup({ status: { state: "running" }, summary: "" });
    await expect(harness.createThread({ message: "hi" })).rejects.toThrow(
      "Fake works only in a project that has its Fake project set.",
    );
  });

  it("does not believe an idle read before the worker was seen running", async () => {
    const t = setup({ status: { state: "idle" }, summary: "Stale." });
    const { nativeId } = await t.harness.createThread({ message: "go", work: WORK });
    await t.harness.poll();
    expect((await t.harness.outcome(nativeId)).working).toBe(true);
    expect(t.calls.map(([verb]) => verb)).toEqual(["start", "status"]);

    t.later(20_000);
    await t.harness.poll();
    expect(await t.harness.outcome(nativeId)).toMatchObject({ working: false, text: "Stale." });
  });

  it("ends the turn once, when a poll finds the worker idle", async () => {
    const t = setup({ status: { state: "running" }, summary: "Fixed it." });
    const { nativeId } = await t.harness.createThread({ message: "go", work: WORK });
    await t.harness.poll();
    t.script.status = { state: "idle" };
    await t.harness.poll();
    await t.harness.poll();
    const ended = t.events.filter((event) => event.type === "turn_ended");
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ nativeId, outcome: { working: false, text: "Fixed it." } });
  });

  it("reports a wait for the owner once and keeps watching", async () => {
    const t = setup({
      status: { state: "needs_input", note: "Approve the push?" },
      summary: "",
    });
    const { nativeId } = await t.harness.createThread({ message: "go", work: WORK });
    await t.harness.poll();
    await t.harness.poll();
    const waits = t.events.filter((event) => event.type === "attention");
    expect(waits).toEqual([
      { type: "attention", nativeId, text: "Approve the push?", key: `${nativeId}-1` },
    ]);
    expect((await t.harness.outcome(nativeId)).working).toBe(true);
  });

  it("steers a working thread and queues when asked to", async () => {
    const t = setup({ status: { state: "running" }, summary: "" });
    const { nativeId } = await t.harness.createThread({ message: "go", work: WORK });
    expect(await t.harness.send(nativeId, { message: "also the docs" })).toEqual({
      status: "accepted",
    });
    expect(await t.harness.send(nativeId, { message: "then tests", queue: true })).toEqual({
      status: "queued",
    });
    expect(t.calls.filter(([verb]) => verb === "send")).toEqual([
      ["send", "R-1", "also the docs", { key: `${nativeId}-1`, steer: true }],
      ["send", "R-1", "then tests", { key: `${nativeId}-2`, steer: false }],
    ]);
  });

  it("passes who asked, logs and returns a start notice, and follows the ref and link the worker hands back", async () => {
    const t = setup({ status: { state: "running" }, summary: "" });
    const worker: CodeWorker = {
      ...t.worker,
      async start(input) {
        t.calls.push(["start", input]);
        return { ref: "R-1", notice: "The orchestrator is gone, so this runs on its own." };
      },
      async send(ref, message, options) {
        t.calls.push(["send", ref, message, options]);
        return { ref: "R-2" };
      },
      async result(ref) {
        t.calls.push(["result", ref]);
        return { summary: "Done.", url: "https://fake.test/threads/work-7" };
      },
    };
    const harness = createWorkerHarness({
      worker,
      host: testHost({ index: t.index }),
      settleMs: 0,
    });
    const created = await harness.createThread({
      message: "go",
      work: WORK,
      requester: "Shop bot",
    });
    expect(created.notice).toBe("The orchestrator is gone, so this runs on its own.");
    expect(t.calls[0]).toEqual([
      "start",
      { key: created.nativeId, ...WORK, brief: "go", requester: "Shop bot" },
    ]);
    expect((await harness.getThread(created.nativeId)).items).toContainEqual({
      kind: "notice",
      id: "n1",
      level: "info",
      text: "The orchestrator is gone, so this runs on its own.",
    });

    await harness.send(created.nativeId, { message: "yes", queue: true });
    t.script.status = { state: "idle" };
    await harness.poll();
    expect(t.calls.filter(([verb]) => verb === "status" || verb === "result")).toEqual([
      ["status", "R-2"],
      ["result", "R-2"],
    ]);
    const [thread] = await harness.listThreads("active");
    expect(thread?.externalUrl).toBe("https://fake.test/threads/work-7");
  });

  it("says it cannot stop a turn when the worker has no cancel", async () => {
    const t = setup({ status: { state: "running" }, summary: "" }, { cancel: false });
    const { nativeId } = await t.harness.createThread({ message: "go", work: WORK });
    expect(t.harness.capabilities().turns.interrupt).toBe(false);
    await expect(t.harness.interrupt(nativeId)).rejects.toThrow("This harness cannot stop a turn.");
  });

  it("is connected only once the worker's own check passed", async () => {
    const t = setup({ status: { state: "running" }, summary: "" });
    expect(t.harness.status()).toEqual({ state: "connecting" });
    expect(await t.harness.remote!.check()).toEqual({ state: "connected" });
    expect(t.harness.status()).toEqual({ state: "connected" });
    expect(t.events).toContainEqual({ type: "status", status: { state: "connected" } });
  });

  it("is disabled with the service's answer when the check fails, and stops polling", async () => {
    const t = setup({
      status: { state: "running" },
      summary: "",
      refused: "Fake refused the token.",
    });
    await t.harness.createThread({ message: "go", work: WORK });
    expect(await t.harness.remote!.check()).toEqual({
      state: "disabled",
      detail: "Fake refused the token.",
    });
    await t.harness.poll();
    expect(t.calls.map(([verb]) => verb)).toEqual(["start", "check"]);
  });

  it("checks a failed worker again after five minutes and recovers", async () => {
    const t = setup({ status: { state: "running" }, summary: "", refused: "Fake is down." });
    await t.harness.remote!.check();
    t.script.refused = undefined;
    t.later(299_000);
    await t.harness.poll();
    expect(t.harness.status()).toEqual({ state: "disabled", detail: "Fake is down." });
    t.later(1_000);
    await t.harness.poll();
    expect(t.harness.status()).toEqual({ state: "connected" });
  });

  it("reports a check that throws as the error's message", async () => {
    const t = setup({ status: { state: "running" }, summary: "" });
    t.worker.check = async () => {
      throw new Error("socket hang up");
    };
    expect(await t.harness.remote!.check()).toEqual({
      state: "disabled",
      detail: "socket hang up",
    });
  });

  it("is disabled, with the reason, while the worker is not set up", async () => {
    const t = setup({ status: { state: "running" }, summary: "", problem: "Add the Fake token." });
    expect(t.harness.status()).toEqual({ state: "disabled", detail: "Add the Fake token." });
    await expect(t.harness.createThread({ message: "go", work: WORK })).rejects.toThrow(
      "Add the Fake token.",
    );
  });
});

describeTurnOutcomeRule("A worker", async (turn: TurnCase) => {
  const t = setup({ status: { state: "running" }, summary: "" });
  const first = turn === "steered" ? "task" : turn === "unanswered" ? "one" : "go";
  const { nativeId } = await t.harness.createThread({ message: first, work: WORK });
  await t.harness.poll();
  if (turn === "answered") {
    t.script.status = { state: "idle" };
    t.script.summary = "Done: 3 files.";
  } else if (turn === "failed") {
    t.script.status = { state: "failed", note: "boom" };
  } else if (turn === "steered") {
    await t.harness.send(nativeId, { message: "also docs" });
    t.script.status = { state: "idle" };
    t.script.summary = "Halfway.";
  } else {
    t.script.status = { state: "idle" };
    t.script.summary = "First done.";
    await t.harness.poll();
    t.script.status = { state: "running" };
    await t.harness.send(nativeId, { message: "two" });
    await t.harness.poll();
    await t.harness.interrupt(nativeId);
    return { harness: t.harness, nativeId, events: t.events };
  }
  await t.harness.poll();
  return { harness: t.harness, nativeId, events: t.events };
});
