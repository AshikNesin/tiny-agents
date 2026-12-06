import type { HarnessHost, IndexedThread, InstanceEvent, ThreadSummary } from "../contracts";
import { badRequest, notFound } from "./errors";
import { ThreadFeed, type ThreadListener } from "./feed";
import { Emitter, firstLine } from "./items";

export interface Booked {
  readonly nativeId: string;
  row: IndexedThread;
  readonly feed: ThreadFeed;
  chain: Promise<void>;
  writes: Promise<void>;
}

export type RowPatch =
  | Partial<IndexedThread>
  | ((row: IndexedThread) => Partial<IndexedThread> | undefined);

export interface NewThread {
  message: string;
  cwd: string;
  model: string | null;
  effort: string | null;
  permissionMode: string;
}

export interface ThreadBookOptions<T extends Booked> {
  instanceId: string;
  host: HarnessHost;
  label: string;
  name: string;
  open(row: IndexedThread): Omit<T, keyof Booked> | undefined;
  onForget?(nativeId: string): void;
}

export class ThreadBook<T extends Booked> {
  readonly events: Emitter<InstanceEvent>;
  private readonly pending = new Map<string, Promise<T | undefined>>();
  private readonly ready = new Map<string, T>();

  constructor(private readonly options: ThreadBookOptions<T>) {
    this.events = new Emitter((error) =>
      options.host.logger.warn(`${options.label} listener failed`, { error: String(error) }),
    );
  }

  fail(what: string, nativeId: string): (error: unknown) => void {
    return (error) =>
      this.options.host.logger.warn(`${this.options.label} ${what} failed`, {
        nativeId,
        error: String(error),
      });
  }

  load(nativeId: string): Promise<T | undefined> {
    const known = this.pending.get(nativeId);
    if (known) return known;
    const { instanceId, host, open } = this.options;
    const current = () => this.pending.get(nativeId) === pending;
    const pending: Promise<T | undefined> = host.index.get(instanceId, nativeId).then(
      (row) => {
        const own = row && current() ? open(row) : undefined;
        if (!row || !own) {
          if (current()) this.pending.delete(nativeId);
          return undefined;
        }
        const record = {
          ...own,
          nativeId,
          row,
          feed: new ThreadFeed(this.fail("watcher", nativeId)),
          chain: Promise.resolve(),
          writes: Promise.resolve(),
        } as T;
        this.ready.set(nativeId, record);
        return record;
      },
      (error: unknown) => {
        if (current()) this.pending.delete(nativeId);
        throw error;
      },
    );
    this.pending.set(nativeId, pending);
    return pending;
  }

  async get(nativeId: string): Promise<T> {
    const record = await this.load(nativeId);
    if (!record) throw notFound(`No ${this.options.name} thread ${nativeId}.`);
    return record;
  }

  peek(nativeId: string): T | undefined {
    return this.ready.get(nativeId);
  }

  loaded(): T[] {
    return [...this.ready.values()];
  }

  forget(nativeId: string): void {
    this.pending.delete(nativeId);
    this.ready.delete(nativeId);
    this.options.onForget?.(nativeId);
  }

  clear(): void {
    this.pending.clear();
    this.ready.clear();
  }

  run(record: T, work: () => unknown): Promise<void> {
    record.chain = record.chain
      .then(async () => {
        await work();
      })
      .catch(this.fail("event", record.nativeId));
    return record.chain;
  }

  save(record: T, patch: RowPatch): Promise<void> {
    const write = record.writes.then(async () => {
      const next = typeof patch === "function" ? patch(record.row) : patch;
      if (!next) return;
      record.row = await this.options.host.index.upsert({
        ...next,
        instanceId: this.options.instanceId,
        nativeId: record.nativeId,
      });
    });
    record.writes = write.catch(this.fail("index write", record.nativeId));
    return write;
  }

  saveData(record: T, patch: object): Promise<void> {
    return this.save(record, (row) => ({ data: { ...row.data, ...patch } }));
  }

  async list(view: "active" | "archived"): Promise<IndexedThread[]> {
    const rows = await this.options.host.index.list(this.options.instanceId);
    return rows
      .filter((row) => row.archived === (view === "archived"))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  unreadable(record: T, error: unknown): void {
    record.feed.error(
      `Could not read the transcript: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  watch(
    nativeId: string,
    listener: ThreadListener,
    start: (record: T, watching: () => boolean) => Promise<void>,
    leave?: (record: T) => void,
  ): () => void {
    let stopped = false;
    let unwatch: (() => void) | undefined;
    const watching = () => !stopped;
    void (async () => {
      const record = await this.get(nativeId);
      if (stopped) return;
      const unsubscribe = record.feed.subscribe(listener);
      unwatch = () => {
        unsubscribe();
        leave?.(record);
      };
      try {
        await start(record, watching);
      } catch (error) {
        this.unreadable(record, error);
      }
    })().catch((error: unknown) => {
      try {
        listener({
          type: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      } catch (failure) {
        this.fail("watcher", nativeId)(failure);
      }
    });
    return () => {
      stopped = true;
      unwatch?.();
    };
  }

  async create(
    nativeId: string,
    thread: NewThread,
    send: () => Promise<unknown>,
  ): Promise<{ nativeId: string }> {
    const { instanceId, host } = this.options;
    const now = host.now();
    await host.index.upsert({
      instanceId,
      nativeId,
      title: firstLine(thread.message.trim(), 100) || "New thread",
      cwd: thread.cwd,
      parentNativeId: null,
      model: thread.model,
      effort: thread.effort,
      permissionMode: thread.permissionMode,
      archived: false,
      createdAt: now,
      updatedAt: now,
      data: {},
    });
    try {
      await send();
    } catch (error) {
      await host.index.remove(instanceId, nativeId);
      this.forget(nativeId);
      throw error;
    }
    this.events.emit({ type: "threads" });
    return { nativeId };
  }

  async archive(
    nativeId: string,
    archived: boolean,
    after?: (record: T) => Promise<void>,
  ): Promise<{ moved: string[] }> {
    const record = await this.get(nativeId);
    await this.save(record, { archived });
    await after?.(record);
    this.events.emit({ type: "threads" });
    return { moved: [nativeId] };
  }

  async rename(
    nativeId: string,
    title: string,
    summary: (record: T) => ThreadSummary | Promise<ThreadSummary>,
  ): Promise<void> {
    const record = await this.get(nativeId);
    const clean = title.trim();
    if (!clean) throw badRequest("A title cannot be empty.");
    await this.save(record, { title: clean.slice(0, 200) });
    record.feed.thread(await summary(record));
    this.events.emit({ type: "threads" });
  }
}
