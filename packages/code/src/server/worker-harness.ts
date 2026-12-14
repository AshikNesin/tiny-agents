import { randomUUID } from "node:crypto";
import {
  NO_CAPABILITIES,
  threadIdOf,
  type Capabilities,
  type CodeWorker,
  type HarnessHost,
  type HarnessInstance,
  type IndexedThread,
  type InstanceStatus,
  type ThreadSettings,
  type ThreadSnapshot,
  type ThreadSummary,
  type TranscriptItem,
  type TurnOutcome,
  type WorkerPullRequest,
  type WorkerStatus,
} from "../contracts";
import { ThreadBook, type Booked } from "./book";
import { HarnessError, upstreamFailed, badRequest, capabilityMissing, unavailable } from "./errors";
import { excerpt } from "./items";
import { turnOutcome } from "./outcome";

const POLL_MS = 10_000;
const SETTLE_MS = 20_000;
const RECHECK_MS = 5 * 60_000;
const LOG_MAX = 60;
const TEXT_MAX = 8_000;

type Entry =
  | { role: "user" | "assistant" | "error" | "note"; text: string }
  | { role: "end"; at: number };

interface WorkData {
  ref?: string;
  url?: string;
  working: boolean;
  seen: boolean;
  sentAt: number;
  attention?: string;
  branch?: string;
  pullRequestUrl?: string;
  workerPullRequests?: WorkerPullRequest[];
  log: Entry[];
}

const EMPTY: WorkData = { working: false, seen: false, sentAt: 0, log: [] };

function dataOf(row: IndexedThread): WorkData {
  const data = row.data as Partial<WorkData>;
  return { ...EMPTY, ...data, log: Array.isArray(data.log) ? data.log : [] };
}

function itemsOf(log: readonly Entry[]): TranscriptItem[] {
  return log.map((entry, i): TranscriptItem => {
    switch (entry.role) {
      case "user":
        return { kind: "user", id: `u${i}`, text: entry.text, attachments: [] };
      case "assistant":
        return { kind: "assistant", id: `a${i}`, text: entry.text };
      case "error":
        return { kind: "notice", id: `e${i}`, level: "error", text: entry.text };
      case "note":
        return { kind: "notice", id: `n${i}`, level: "info", text: entry.text };
      case "end":
        return { kind: "turn", id: `t${i}` };
    }
  });
}

function lastEnd(log: readonly Entry[]): number | undefined {
  for (let i = log.length - 1; i >= 0; i--) {
    const entry = log[i]!;
    if (entry.role === "end") return entry.at;
  }
  return undefined;
}

const clip = (text: string) => excerpt(text, TEXT_MAX);

function appended(log: readonly Entry[], ...entries: Entry[]): Entry[] {
  return [...log, ...entries].slice(-LOG_MAX);
}

export interface WorkerHarnessOptions {
  worker: CodeWorker;
  host: HarnessHost;
  pollMs?: number;
  settleMs?: number;
}

export interface WorkerHarness extends HarnessInstance {
  poll(): Promise<void>;
}

type Live = Booked;

export function createWorkerHarness(options: WorkerHarnessOptions): WorkerHarness {
  const { worker, host } = options;
  const instanceId = worker.id;
  const pollMs = options.pollMs ?? worker.pollMs ?? POLL_MS;
  const settleMs = options.settleMs ?? SETTLE_MS;
  let timer: ReturnType<typeof setInterval> | undefined;
  let polling: Promise<void> | undefined;
  let checked: { at: number; problem: string | undefined } | undefined;
  let checking: Promise<InstanceStatus> | undefined;

  const book = new ThreadBook<Live>({
    instanceId,
    host,
    label: worker.label,
    name: worker.label,
    open: () => ({}),
  });

  const capabilities: Capabilities = {
    ...NO_CAPABILITIES,
    turns: {
      ...NO_CAPABILITIES.turns,
      interrupt: worker.capabilities.cancel,
      steer: worker.capabilities.steer,
      queue: true,
    },
    threads: { ...NO_CAPABILITIES.threads, archive: true, rename: true },
    settings: {
      ...NO_CAPABILITIES.settings,
      modelSwitch: typeof worker.models === "function" && typeof worker.configure === "function",
    },
  };

  function summaryOf(row: IndexedThread): ThreadSummary {
    const data = dataOf(row);
    return {
      id: threadIdOf(instanceId, row.nativeId),
      instanceId,
      kind: worker.id,
      nativeId: row.nativeId,
      title: row.title || worker.label,
      cwd: row.cwd,
      model: row.model,
      parentId: null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      working: data.working,
      archived: row.archived,
      cursor: data.log.length,
      ...(data.url ? { externalUrl: data.url } : {}),
    };
  }

  function snapshotOf(row: IndexedThread): ThreadSnapshot {
    return {
      thread: summaryOf(row),
      items: itemsOf(dataOf(row).log),
      settings: { model: row.model, effort: null, permissionMode: null },
      queued: [],
      jobs: [],
      children: [],
      context: { used: 0 },
      costUsd: 0,
    };
  }

  function outcomeOf(row: IndexedThread): TurnOutcome {
    const data = dataOf(row);
    return turnOutcome({
      thread: summaryOf(row),
      items: itemsOf(data.log),
      endedAt: lastEnd(data.log),
    });
  }

  function show(live: Live): void {
    const snapshot = snapshotOf(live.row);
    live.feed.items(snapshot.items, snapshot.thread.cursor);
    live.feed.state({ working: snapshot.thread.working });
    live.feed.thread(snapshot.thread);
  }

  function ready(): void {
    const problem = worker.problem();
    if (problem) throw unavailable(problem);
  }

  async function endTurn(live: Live, entries: Entry[], extra: Partial<WorkData> = {}) {
    await book.save(live, (row) => {
      const data = dataOf(row);
      return {
        data: {
          ...data,
          ...extra,
          working: false,
          seen: false,
          attention: undefined,
          log: appended(data.log, ...entries, { role: "end", at: host.now().getTime() }),
        },
      };
    });
    show(live);
    book.events.emit({ type: "threads" });
    book.events.emit({
      type: "turn_ended",
      nativeId: live.nativeId,
      outcome: outcomeOf(live.row),
    });
  }

  async function settle(live: Live, status: WorkerStatus): Promise<void> {
    const data = dataOf(live.row);
    const ref = data.ref;
    if (!ref || !data.working) return;
    switch (status.state) {
      case "queued":
        return;
      case "running":
        if (!data.seen || data.attention) {
          await book.saveData(live, { seen: true, attention: undefined });
        }
        return;
      case "needs_input": {
        const note = status.note?.trim() || `${worker.label} is waiting for an answer.`;
        if (data.attention === note) return;
        await book.saveData(live, { seen: true, attention: note });
        book.events.emit({
          type: "attention",
          nativeId: live.nativeId,
          text: note,
          key: `${live.nativeId}-${data.log.length}`,
        });
        return;
      }
      case "idle": {
        if (!data.seen && host.now().getTime() - data.sentAt < settleMs) return;
        const result = await worker.result(ref);
        await endTurn(live, [{ role: "assistant", text: clip(result.summary) }], {
          ...(result.branch ? { branch: result.branch } : {}),
          ...(result.pullRequestUrl ? { pullRequestUrl: result.pullRequestUrl } : {}),
          ...(result.url ? { url: result.url } : {}),
          ...(result.workerPullRequests ? { workerPullRequests: result.workerPullRequests } : {}),
        });
        return;
      }
      case "failed":
        await endTurn(live, [
          { role: "error", text: clip(status.note || `${worker.label} stopped with an error.`) },
        ]);
        return;
      case "cancelled":
        await endTurn(live, []);
        return;
    }
  }

  async function pollOnce(): Promise<void> {
    if (worker.problem()) return;
    if (checked?.problem && host.now().getTime() - checked.at >= RECHECK_MS) await check();
    if (checked?.problem) return;
    const rows = await host.index.list(instanceId);
    for (const row of rows) {
      const data = dataOf(row);
      if (!data.working || !data.ref || row.archived) continue;
      const live = await book.load(row.nativeId);
      if (!live) continue;
      await book.run(live, async () => settle(live, await worker.status(data.ref!)));
    }
  }

  function poll(): Promise<void> {
    polling ??= pollOnce()
      .catch((error: unknown) =>
        host.logger.warn(`${worker.label} poll failed`, { error: String(error) }),
      )
      .finally(() => {
        polling = undefined;
      });
    return polling;
  }

  function status(): InstanceStatus {
    const problem = worker.problem();
    if (problem) return { state: "disabled", detail: problem };
    if (!checked) return { state: "connecting" };
    return checked.problem
      ? { state: "disabled", detail: checked.problem }
      : { state: "connected" };
  }

  async function checkOnce(): Promise<InstanceStatus> {
    const missing = worker.problem();
    const problem =
      missing ??
      (await worker
        .check()
        .catch((error: unknown) => (error instanceof Error ? error.message : String(error))));
    checked = { at: host.now().getTime(), problem };
    const next = status();
    book.events.emit({ type: "status", status: next });
    return next;
  }

  function check(): Promise<InstanceStatus> {
    checking ??= checkOnce().finally(() => {
      checking = undefined;
    });
    return checking;
  }

  return {
    id: instanceId,
    kind: worker.id,
    label: worker.label,
    remote: { binding: worker.binding, check },
    capabilities: () => capabilities,
    poll,

    start() {
      if (timer) return;
      timer = setInterval(() => void poll(), pollMs);
      timer.unref?.();
      book.events.emit({ type: "status", status: status() });
      book.events.emit({ type: "connected" });
      void check().then(() => poll());
    },

    stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      book.clear();
    },

    status,
    subscribe: (listener) => book.events.add(listener),

    async listThreads(view) {
      return (await book.list(view)).map(summaryOf);
    },

    async getThread(nativeId) {
      return snapshotOf((await book.get(nativeId)).row);
    },

    watchThread(nativeId, listener) {
      return book.watch(nativeId, listener, async (live) => {
        live.feed.snapshot(snapshotOf(live.row), "waiting");
      });
    },

    async outcome(nativeId) {
      return outcomeOf((await book.get(nativeId)).row);
    },

    async createThread(input) {
      ready();
      const work = input.work;
      if (!work) {
        throw badRequest(
          `${worker.label} works only in a project that has its ${worker.binding.label} set.`,
        );
      }
      const nativeId = randomUUID().replaceAll("-", "");
      const message = clip(input.message);
      let notice: string | undefined;
      const created = await book.create(
        nativeId,
        {
          message: work.title || message,
          cwd: input.cwd ?? work.repo,
          model: input.model ?? null,
          effort: null,
          permissionMode: "default",
        },
        async () => {
          const started = await answered(
            worker.start({
              key: nativeId,
              ...work,
              brief: input.message,
              ...(input.model ? { model: input.model } : {}),
              ...(input.requester ? { requester: input.requester } : {}),
            }),
          );
          if (!started.ref) throw upstreamFailed(`${worker.label} started nothing.`);
          notice = started.notice;
          const data: WorkData = {
            ref: started.ref,
            ...(started.url ? { url: started.url } : {}),
            working: true,
            seen: false,
            sentAt: host.now().getTime(),
            branch: work.branch,
            log: [
              { role: "user", text: message },
              ...(notice ? [{ role: "note" as const, text: clip(notice) }] : []),
            ],
          };
          await host.index.upsert({ instanceId, nativeId, data: { ...data } });
        },
      );
      return notice ? { ...created, notice } : created;
    },

    async send(nativeId, input) {
      ready();
      const live = await book.get(nativeId);
      const data = dataOf(live.row);
      if (!data.ref) throw badRequest(`This thread never started at ${worker.label}.`);
      const steer = worker.capabilities.steer && data.working && !input.queue;
      const sent = await answered(
        worker.send(data.ref, input.message, {
          key: `${nativeId}-${data.log.length}`,
          steer,
        }),
      );
      await book.save(live, (row) => {
        const now = dataOf(row);
        return {
          data: {
            ...now,
            ...(sent?.ref ? { ref: sent.ref } : {}),
            working: true,
            seen: now.working ? now.seen : false,
            sentAt: host.now().getTime(),
            attention: undefined,
            log: appended(now.log, { role: "user", text: clip(input.message) }),
          },
        };
      });
      show(live);
      book.events.emit({ type: "threads" });
      return { status: data.working && !steer ? "queued" : "accepted" };
    },

    async interrupt(nativeId) {
      if (!worker.cancel) throw capabilityMissing("stop a turn");
      const live = await book.get(nativeId);
      const data = dataOf(live.row);
      if (!data.ref || !data.working) return;
      await worker.cancel(data.ref);
      await book.run(live, () => endTurn(live, [{ role: "note", text: "Stopped." }]));
    },

    archive: (nativeId, archived) => book.archive(nativeId, archived),
    rename: (nativeId, title) => book.rename(nativeId, title, (live) => summaryOf(live.row)),
    externalUrl: (thread) => thread.externalUrl,
    models: async () => (await worker.models?.()) ?? [],
    ...(capabilities.settings.modelSwitch ? { updateSettings } : {}),
  };

  async function updateSettings(
    nativeId: string,
    change: Partial<ThreadSettings>,
  ): Promise<ThreadSettings> {
    if (change.effort || change.permissionMode) {
      throw badRequest(`${worker.label} takes only a model here.`);
    }
    const live = await book.get(nativeId);
    if (change.model !== undefined) {
      const model = change.model?.trim();
      if (!model) {
        throw badRequest(`Pick a model: ${worker.label} cannot go back to its default.`);
      }
      const { ref } = dataOf(live.row);
      if (!ref) throw badRequest(`This thread never started at ${worker.label}.`);
      await answered(worker.configure!(ref, { model }));
      await book.save(live, () => ({ model }));
      show(live);
    }
    return { model: live.row.model, effort: null, permissionMode: null };
  }
}

async function answered<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof HarnessError) throw error;
    throw upstreamFailed(error instanceof Error ? error.message : String(error));
  }
}

export function workOf(row: Pick<IndexedThread, "data">): {
  ref?: string;
  url?: string;
  branch?: string;
  pullRequestUrl?: string;
  workerPullRequests?: WorkerPullRequest[];
} {
  const { ref, url, branch, pullRequestUrl, workerPullRequests } = dataOf(row as IndexedThread);
  return { ref, url, branch, pullRequestUrl, workerPullRequests };
}
