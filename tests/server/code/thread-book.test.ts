import { describe, expect, it } from "vite-plus/test";
import type {
  IndexedThread,
  InstanceEvent,
  ThreadEvent,
  ThreadSummary,
} from "@tiny-agents/code/contracts";
import { memoryIndex, testHost } from "@tiny-agents/code/testing";
import { ThreadBook, type Booked } from "../../../packages/code/src/server/book";

interface Rec extends Booked {
  marks: string[];
}

const NOW = new Date("2026-12-01T10:00:00Z");

function setup(options: { index?: ReturnType<typeof memoryIndex>; refuse?: string } = {}) {
  const index = options.index ?? memoryIndex();
  const host = testHost({ index, now: () => NOW });
  const forgotten: string[] = [];
  const opened: string[] = [];
  const book = new ThreadBook<Rec>({
    instanceId: "fake",
    host,
    label: "fake",
    name: "Fake",
    open: (row) => {
      opened.push(row.nativeId);
      return row.nativeId === options.refuse ? undefined : { marks: [] };
    },
    onForget: (nativeId) => forgotten.push(nativeId),
  });
  const events: InstanceEvent[] = [];
  book.events.add((event) => events.push(event));
  return { book, index, host, forgotten, opened, events };
}

function row(nativeId: string, extra: Partial<IndexedThread> = {}) {
  return { instanceId: "fake", nativeId, title: nativeId, ...extra };
}

function summary(record: Rec): ThreadSummary {
  return {
    id: `fake:${record.nativeId}`,
    instanceId: "fake",
    kind: "fake",
    nativeId: record.nativeId,
    title: record.row.title,
    cwd: record.row.cwd,
    model: null,
    parentId: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    working: false,
    archived: record.row.archived,
    cursor: 0,
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the thread book", () => {
  it("opens a thread from the index once, and knows only the threads its driver accepts", async () => {
    const { book, index, opened } = setup({ refuse: "bad" });
    await index.upsert(row("t1"));
    await index.upsert(row("bad"));

    const [first, again] = await Promise.all([book.load("t1"), book.load("t1")]);
    expect(first).toBe(again);
    expect(first).toMatchObject({ nativeId: "t1", marks: [], row: { title: "t1" } });
    expect(opened).toEqual(["t1"]);
    expect(book.peek("t1")).toBe(first);

    expect(await book.load("bad")).toBeUndefined();
    await expect(book.get("t2")).rejects.toMatchObject({
      status: 404,
      message: "No Fake thread t2.",
    });
    await index.upsert(row("t2"));
    expect((await book.get("t2")).nativeId).toBe("t2");
  });

  it("looks a thread up again after the index failed to answer", async () => {
    const index = memoryIndex();
    await index.upsert(row("t1"));
    let failures = 1;
    const flaky = {
      ...index,
      get: async (instanceId: string, nativeId: string) => {
        if (failures-- > 0) throw new Error("database is locked");
        return index.get(instanceId, nativeId);
      },
    };
    const { book } = setup({ index: flaky as typeof index });

    await expect(book.load("t1")).rejects.toThrow("database is locked");
    expect((await book.get("t1")).nativeId).toBe("t1");
  });

  it("keeps a thread forgotten or cleared while it was loading out of the book", async () => {
    const index = memoryIndex();
    await index.upsert(row("t1"));
    await index.upsert(row("t2"));
    const answers: Array<() => void> = [];
    const slow = {
      ...index,
      get: (instanceId: string, nativeId: string) =>
        new Promise<IndexedThread | undefined>((resolve) =>
          answers.push(() => resolve(index.rows.get(`${instanceId}:${nativeId}`))),
        ),
    };
    const { book, opened } = setup({ index: slow as typeof index });

    const forgotten = book.load("t1");
    const cleared = book.load("t2");
    book.forget("t1");
    book.clear();
    for (const answer of answers) answer();

    expect(await forgotten).toBeUndefined();
    expect(await cleared).toBeUndefined();
    expect(book.loaded()).toEqual([]);
    expect(opened).toEqual([]);
  });

  it("runs a thread's work one at a time, and goes on after a failure", async () => {
    const { book, index, host } = setup();
    await index.upsert(row("t1"));
    const record = await book.get("t1");
    let release = () => {};
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });

    const first = book.run(record, async () => {
      await slow;
      record.marks.push("slow");
    });
    void book.run(record, () => {
      throw new Error("boom");
    });
    const last = book.run(record, () => record.marks.push("after"));
    await tick();
    expect(record.marks).toEqual([]);
    release();
    await Promise.all([first, last]);

    expect(record.marks).toEqual(["slow", "after"]);
    expect(host.logs).toEqual([
      {
        level: "warn",
        message: "fake event failed",
        fields: { nativeId: "t1", error: "Error: boom" },
      },
    ]);
  });

  it("writes a thread's row in order, each write seeing the one before", async () => {
    const index = memoryIndex();
    const upsert = index.upsert.bind(index);
    let failNext = false;
    index.upsert = async (input) => {
      if (failNext) {
        failNext = false;
        throw new Error("disk full");
      }
      return upsert(input);
    };
    const { book, host } = setup({ index });
    await index.upsert(row("t1"));
    const record = await book.get("t1");

    await Promise.all([
      book.saveData(record, { a: 1 }),
      book.saveData(record, { b: 2 }),
      book.save(record, { title: "Named" }),
    ]);
    expect(index.rows.get("fake:t1")).toMatchObject({ title: "Named", data: { a: 1, b: 2 } });
    expect(record.row).toBe(index.rows.get("fake:t1"));

    failNext = true;
    await expect(book.save(record, { title: "Lost" })).rejects.toThrow("disk full");
    await book.save(record, (current) => ({ title: `${current.title} again` }));
    await book.save(record, () => undefined);

    expect(index.rows.get("fake:t1")?.title).toBe("Named again");
    expect(host.logs).toEqual([
      {
        level: "warn",
        message: "fake index write failed",
        fields: { nativeId: "t1", error: "Error: disk full" },
      },
    ]);
  });

  it("lists active or archived threads, the latest first", async () => {
    const { book, index } = setup();
    await index.upsert(row("old", { updatedAt: new Date("2026-12-01T08:00:00Z") }));
    await index.upsert(row("new", { updatedAt: new Date("2026-12-01T09:00:00Z") }));
    await index.upsert(row("gone", { archived: true }));
    await index.upsert({ ...row("other"), instanceId: "elsewhere" });

    expect((await book.list("active")).map((thread) => thread.nativeId)).toEqual(["new", "old"]);
    expect((await book.list("archived")).map((thread) => thread.nativeId)).toEqual(["gone"]);
  });

  it("creates a thread titled by its first line, and takes it back when the first send fails", async () => {
    const { book, index, events, forgotten } = setup();
    const sent: string[] = [];

    expect(
      await book.create(
        "t1",
        {
          message: `  ${"x".repeat(120)}\nmore`,
          cwd: "/work",
          model: "m1",
          effort: "high",
          permissionMode: "plan",
        },
        async () => {
          sent.push((await book.get("t1")).row.cwd ?? "");
        },
      ),
    ).toEqual({ nativeId: "t1" });
    expect(sent).toEqual(["/work"]);
    expect(index.rows.get("fake:t1")).toEqual({
      instanceId: "fake",
      nativeId: "t1",
      title: `${"x".repeat(99)}…`,
      cwd: "/work",
      parentNativeId: null,
      model: "m1",
      effort: "high",
      permissionMode: "plan",
      archived: false,
      createdAt: NOW,
      updatedAt: NOW,
      data: {},
    });
    expect(events).toEqual([{ type: "threads" }]);

    await expect(
      book.create(
        "t2",
        { message: "   ", cwd: "/work", model: null, effort: null, permissionMode: "default" },
        async () => {
          expect((await book.get("t2")).row.title).toBe("New thread");
          throw new Error("worker down");
        },
      ),
    ).rejects.toThrow("worker down");
    expect(index.rows.has("fake:t2")).toBe(false);
    expect(book.peek("t2")).toBeUndefined();
    expect(forgotten).toEqual(["t2"]);
    expect(events).toEqual([{ type: "threads" }]);
    await expect(book.get("t2")).rejects.toMatchObject({ status: 404 });
  });

  it("archives a thread, then lets the driver finish before the list changes", async () => {
    const { book, index, events } = setup();
    await index.upsert(row("t1"));
    const seen: Array<[boolean, number]> = [];

    expect(
      await book.archive("t1", true, async (record) => {
        seen.push([record.row.archived, events.length]);
      }),
    ).toEqual({ moved: ["t1"] });

    expect(seen).toEqual([[true, 0]]);
    expect(index.rows.get("fake:t1")?.archived).toBe(true);
    expect(events).toEqual([{ type: "threads" }]);
    expect((await book.list("archived")).map((thread) => thread.nativeId)).toEqual(["t1"]);
  });

  it("renames a thread with a trimmed title of at most 200 characters, and tells its watchers", async () => {
    const { book, index, events } = setup();
    await index.upsert(row("t1"));
    const record = await book.get("t1");
    const watched: ThreadEvent[] = [];
    record.feed.subscribe((event) => watched.push(event));
    record.feed.snapshot({
      thread: summary(record),
      items: [],
      settings: { model: null, effort: null, permissionMode: null },
      queued: [],
      jobs: [],
      children: [],
      context: { used: 0 },
      costUsd: 0,
    });
    watched.length = 0;

    await expect(book.rename("t1", "   ", summary)).rejects.toMatchObject({
      status: 400,
      message: "A title cannot be empty.",
    });
    await book.rename("t1", `  ${"y".repeat(250)}  `, summary);

    expect(index.rows.get("fake:t1")?.title).toBe("y".repeat(200));
    expect(events).toEqual([{ type: "threads" }]);
    expect(watched).toEqual([
      { type: "thread", thread: expect.objectContaining({ title: "y".repeat(200) }) },
    ]);
  });

  it("watches a thread: the driver's start, its failure as an error, and leaving", async () => {
    const { book, index } = setup();
    await index.upsert(row("t1"));
    await index.upsert(row("t2"));
    const left: string[] = [];

    const seen: ThreadEvent[] = [];
    const unwatch = book.watch(
      "t1",
      (event) => seen.push(event),
      async (record, watching) => {
        record.marks.push(`started:${watching()}`);
        record.feed.error("hello");
      },
      (record) => left.push(record.nativeId),
    );
    await tick();
    const record = await book.get("t1");
    expect(record.marks).toEqual(["started:true"]);
    expect(seen).toEqual([{ type: "error", message: "hello" }]);
    expect(record.feed.size).toBe(1);
    unwatch();
    expect(record.feed.size).toBe(0);
    expect(left).toEqual(["t1"]);

    const failed: ThreadEvent[] = [];
    book.watch(
      "t2",
      (event) => failed.push(event),
      async () => {
        throw new Error("no history");
      },
    );
    await tick();
    expect(failed).toEqual([
      { type: "error", message: "Could not read the transcript: no history" },
    ]);

    const missing: ThreadEvent[] = [];
    book.watch(
      "t9",
      (event) => missing.push(event),
      async () => undefined,
    );
    await tick();
    expect(missing).toEqual([{ type: "error", message: "No Fake thread t9." }]);

    const early: string[] = [];
    const leaveAtOnce = book.watch(
      "t1",
      () => undefined,
      async () => {
        early.push("started");
      },
    );
    leaveAtOnce();
    await tick();
    expect(early).toEqual([]);
    expect(record.feed.size).toBe(0);
  });
});
