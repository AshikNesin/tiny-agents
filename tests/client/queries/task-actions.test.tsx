import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "sonner";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { usePaletteTasks, useTaskActions, useTaskThread } from "@/queries/tasks";
import type { Task, TaskThread } from "../../../apps/web/src/shared/api/tasks";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;
let actions!: ReturnType<typeof useTaskActions>;

function task(overrides: Partial<Task>): Task {
  return {
    id: "t1",
    title: "Book my flight",
    description: "",
    status: "in_progress",
    priority: "medium",
    dueAt: null,
    completedAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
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

const emptyThread: TaskThread = { messages: [], waits: [], busy: false, queued: [] };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Probe() {
  actions = useTaskActions();
  const tasks = usePaletteTasks(true);
  useTaskThread("t1");
  return (
    <ul>
      {(tasks ?? []).map((row) => (
        <li key={row.id}>{`${row.title} · ${row.status} · ${row.state}`}</li>
      ))}
    </ul>
  );
}

function mount() {
  render(
    <AppQueryProvider>
      <Probe />
      <Toaster />
    </AppQueryProvider>,
  );
}

describe("useTaskActions", () => {
  let server: Task[];

  beforeEach(() => {
    api = fakeApi();
    server = [task({})];
    api.get("/tasks", () => server);
    api.get("/tasks/:id/thread", () => emptyThread);
  });

  it("save shows the change at once, then reads the list and thread again once the server agrees", async () => {
    const answered = deferred<void>();
    api.patch<{ title: string }>("/tasks/:id", (request) =>
      answered.promise.then(() => {
        server = [task({ title: request.body.title })];
        return server[0];
      }),
    );
    mount();
    await screen.findByText("Book my flight · in_progress · working");
    const listReads = api.sent("GET", "/tasks").length;
    const threadReads = api.sent("GET", "/tasks/t1/thread").length;

    let saving!: Promise<void>;
    act(() => {
      saving = actions.save(server[0]!, { title: "Book a train" });
    });

    expect(await screen.findByText("Book a train · in_progress · working")).toBeInTheDocument();
    expect(api.sent("GET", "/tasks")).toHaveLength(listReads);

    answered.resolve();
    await act(() => saving);

    expect(api.sent("GET", "/tasks")).toHaveLength(listReads + 1);
    expect(api.sent("GET", "/tasks/t1/thread")).toHaveLength(threadReads + 1);
    expect(screen.getByText("Book a train · in_progress · working")).toBeInTheDocument();
  });

  it("save puts the old value back and says why when the server refuses", async () => {
    api.patch("/tasks/:id", () => {
      throw new ApiFailure(400, "Title is too long");
    });
    mount();
    await screen.findByText("Book my flight · in_progress · working");

    await act(() => actions.save(server[0]!, { title: "x".repeat(10) }));

    expect(screen.getByText("Book my flight · in_progress · working")).toBeInTheDocument();
    expect(await screen.findByText("Title is too long")).toBeInTheDocument();
  });

  it("reopening a bot's task that waits on someone puts it back to waiting, not working", async () => {
    const answered = deferred<void>();
    server = [
      task({
        status: "done",
        state: "done",
        completedAt: "2026-10-02T00:00:00.000Z",
        waitingFor: "the landlord's reply",
      }),
    ];
    api.patch("/tasks/:id", () => answered.promise.then(() => server[0]));
    mount();
    await screen.findByText("Book my flight · done · done");

    act(() => actions.reopen(server[0]!));

    expect(await screen.findByText("Book my flight · in_progress · waiting")).toBeInTheDocument();
    expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
      { status: "in_progress" },
    ]);
    answered.resolve();
  });

  it("reopening a to-do puts it back to do", async () => {
    server = [
      task({
        bot: null,
        conversationId: null,
        status: "done",
        state: "done",
        completedAt: "2026-10-02T00:00:00.000Z",
      }),
    ];
    const answered = deferred<void>();
    api.patch("/tasks/:id", () => answered.promise.then(() => server[0]));
    mount();
    await screen.findByText("Book my flight · done · done");

    act(() => actions.reopen(server[0]!));

    expect(await screen.findByText("Book my flight · todo · todo")).toBeInTheDocument();
    answered.resolve();
  });

  it("a refused reply says why and tells the composer to keep the text", async () => {
    api.post("/tasks/:id/reply", () => {
      throw new ApiFailure(409, "The bot is gone");
    });
    mount();
    await screen.findByText("Book my flight · in_progress · working");

    let sent: unknown;
    await act(async () => {
      sent = await actions.reply("t1", { text: "Window seat please" });
    });

    expect(sent).toBeNull();
    expect(await screen.findByText("The bot is gone")).toBeInTheDocument();
    await waitFor(() => expect(api.sent("POST", "/tasks/t1/reply")).toHaveLength(1));
  });
});
