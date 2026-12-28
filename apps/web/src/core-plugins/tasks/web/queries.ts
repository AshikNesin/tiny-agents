import type { DismissReason } from "../../../shared/checkin";
import { useEffect, useMemo, useState } from "react";
import { type QueryClient, useQueries, useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { toast } from "sonner";
import {
  askKey,
  type Task,
  type TaskAnswerBody,
  type TaskApprovalBody,
  type TaskHandOverBody,
  type TaskHome,
  type TaskUpdateBody,
} from "../contract";
import type { TaskStatus } from "../../../shared/machines/task";
import { TASKS_KEY, tasksApi } from "./tasks-api";
import { isHeld, undoableDelete } from "../../../client/lib/held-delete";
import { errorMessage } from "../../../client/lib/errors";
import type { QuickTask } from "./task-quick-add";
import { nextWake } from "./task-inbox";
import { onTasksChanged } from "../../../client/store/bots";
import { chatSessions } from "../../../client/store/chats";
import { RESOURCE_QUERY, useResource } from "../../../client/queries/resource";

const BUSY_POLL_MS = 3_000;
const WAKE_SLACK_MS = 1_000;

const heldKey = (id: string) => `task:${id}`;

const homeShown = async (): Promise<TaskHome> => {
  const home = await tasksApi.list();
  return { ...home, tasks: home.tasks.filter((task) => !isHeld(heldKey(task.id))) };
};

function useHome(enabled = true) {
  const resource = useResource(TASKS_KEY, homeShown, "Failed to load tasks", {
    enabled,
    refetchInterval: (query) => {
      const wake = nextWake(query.state.data, Date.now());
      return wake === null ? false : wake + WAKE_SLACK_MS;
    },
  });
  const { refresh } = resource;
  useEffect(() => onTasksChanged(() => void refresh()), [refresh]);
  return resource;
}

export function useTaskHome(enabled = true) {
  const resource = useHome(enabled);
  return {
    resource,
    home: resource.latest,
    tasks: resource.latest?.tasks,
    needsYou: resource.latest?.needsYou ?? 0,
  };
}

const threadKey = (id: string) => ["tasks", "thread", id] as const;
const readThread = (id: string) => tasksApi.thread({ params: { id } });
const WAITS_SETTLE_CAP_MS = 1_500;

export function useWaitsSettled(taskIds: readonly string[], botIds: readonly string[]): boolean {
  const threads = useQueries({
    queries: taskIds.map((id) => ({
      queryKey: threadKey(id),
      queryFn: () => readThread(id),
      ...RESOURCE_QUERY,
    })),
  });
  const tasksSettled = threads.every((thread) => thread.data !== undefined || thread.isError);
  const botsSettled = useStore(chatSessions.store, (state) =>
    botIds.every(
      (id) => state.sessions[id]?.loaded || Boolean(state.sessions[id]?.messages.length),
    ),
  );
  const [capped, setCapped] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setCapped(true), WAITS_SETTLE_CAP_MS);
    return () => clearTimeout(timer);
  }, []);
  return capped || (tasksSettled && botsSettled);
}

export function useTaskThread(id: string) {
  const resource = useResource(
    threadKey(id),
    () => readThread(id),
    "Failed to load the task's thread",
    {
      refetchInterval: (query) =>
        query.state.data?.busy && query.state.data.waits.length === 0 ? BUSY_POLL_MS : false,
    },
  );
  const { refresh } = resource;
  useEffect(() => onTasksChanged(() => void refresh()), [refresh]);
  return resource;
}

const NO_BOTS: ReadonlySet<string> = new Set();

export function useWorkingBotIds(enabled: boolean): ReadonlySet<string> {
  const tasks = useHome(enabled).latest?.tasks;
  return useMemo(() => {
    const ids = (tasks ?? []).flatMap((task) =>
      task.phase === "running" && task.bot ? [task.bot.id] : [],
    );
    return ids.length === 0 ? NO_BOTS : new Set(ids);
  }, [tasks]);
}

export const usePaletteTasks = (enabled: boolean) => useHome(enabled).latest;

const TASKS_PREFIX = ["tasks"] as const;

function patchTasks(home: TaskHome | undefined, change: (task: Task) => Task) {
  return home ? { ...home, tasks: home.tasks.map(change) } : home;
}

function reopenedStatus(task: Pick<Task, "bot">): TaskStatus {
  return task.bot ? "in_progress" : "todo";
}

type StatusFacts = Pick<Task, "status" | "phase" | "ask" | "completedAt">;

const factsOf = (task: Task): StatusFacts => ({
  status: task.status,
  phase: task.phase,
  ask: task.ask,
  completedAt: task.completedAt,
});

function taskActions(client: QueryClient) {
  const refresh = () => client.invalidateQueries({ queryKey: TASKS_PREFIX });
  const patch = (id: string, change: Partial<Task>) =>
    client.setQueryData<TaskHome>(TASKS_KEY, (home) =>
      patchTasks(home, (task) => (task.id === id ? { ...task, ...change } : task)),
    );

  const attempt = async <T>(failed: string, call: () => Promise<T>): Promise<T | null> => {
    try {
      const result = await call();
      await refresh();
      return result;
    } catch (error) {
      toast.error(errorMessage(error, failed));
      return null;
    }
  };
  const settled = async <T>(call: () => Promise<T>): Promise<T> => {
    const result = await call();
    await refresh();
    return result;
  };

  const changeStatus = (label: string, to: (task: Task) => StatusFacts) => (task: Task) => {
    const before = client.getQueryData<TaskHome>(TASKS_KEY);
    const next = to(task);
    patch(task.id, next);
    const changed = tasksApi
      .update({ params: { id: task.id }, body: { status: next.status } })
      .then(
        () => true,
        (error: unknown) => {
          client.setQueryData(TASKS_KEY, before);
          toast.error(errorMessage(error, "Failed to update the task"));
          return false;
        },
      )
      .finally(() => void refresh());
    const undo = async () => {
      if (!(await changed)) return;
      patch(task.id, factsOf(task));
      const undone = await attempt("Failed to undo", () =>
        tasksApi.update({ params: { id: task.id }, body: { status: task.status } }),
      );
      if (undone === null) await refresh();
    };
    toast(label, { action: { label: "Undo", onClick: () => void undo() } });
  };

  return {
    markDone: changeStatus("Marked done", () => ({
      status: "done",
      phase: "done",
      ask: null,
      completedAt: new Date().toISOString(),
    })),
    reopen: changeStatus("Reopened", (task) => ({
      status: reopenedStatus(task),
      phase: !task.bot ? "todo" : task.waitingFor ? "waiting" : "running",
      ask: null,
      completedAt: null,
    })),
    markAllDone: (tasks: readonly Task[]) => {
      if (tasks.length === 0) return;
      const before = client.getQueryData<TaskHome>(TASKS_KEY);
      const setStatus = (task: Task, status: TaskStatus) =>
        tasksApi.update({ params: { id: task.id }, body: { status } });
      const completedAt = new Date().toISOString();
      for (const task of tasks) {
        patch(task.id, { status: "done", phase: "done", ask: null, completedAt });
      }
      const changed = Promise.all(tasks.map((task) => setStatus(task, "done")))
        .then(
          () => true,
          (error: unknown) => {
            client.setQueryData(TASKS_KEY, before);
            toast.error(errorMessage(error, "Failed to update the tasks"));
            return false;
          },
        )
        .finally(() => void refresh());
      const undo = async () => {
        if (!(await changed)) return;
        for (const task of tasks) patch(task.id, factsOf(task));
        await attempt("Failed to undo", () =>
          Promise.all(tasks.map((task) => setStatus(task, task.status))),
        );
      };
      toast(`Marked ${tasks.length} done`, {
        action: { label: "Undo", onClick: () => void undo() },
      });
    },
    remove: (task: Task) =>
      undoableDelete({
        key: heldKey(task.id),
        title: "Deleted",
        description: task.title,
        hide: () =>
          client.setQueryData<TaskHome>(TASKS_KEY, (home) =>
            home ? { ...home, tasks: home.tasks.filter((row) => row.id !== task.id) } : home,
          ),
        remove: (options) => tasksApi.remove({ params: { id: task.id }, ...options }),
        failed: "Failed to delete the task",
        refresh: () => void refresh(),
      }),
    save: async (task: Task, input: TaskUpdateBody) => {
      const before = client.getQueryData<TaskHome>(TASKS_KEY);
      patch(task.id, input);
      const saved = await attempt("Failed to save the task", () =>
        tasksApi.update({ params: { id: task.id }, body: input }),
      );
      if (saved === null) client.setQueryData(TASKS_KEY, before);
    },
    move: async (task: Pick<Task, "id" | "bot">, botId: string) => {
      const moved = await attempt(
        task.bot ? "Failed to move the task" : "Failed to hand it over",
        () => tasksApi.move({ params: { id: task.id }, body: { botId } }),
      );
      if (!moved) return;
      const name = moved.bot?.name ?? "the bot";
      toast.success(task.bot ? `Moved to ${name}` : `Handed to ${name}`);
    },
    addTodo: (todo: QuickTask) =>
      attempt("Failed to add the to-do", () =>
        tasksApi.create({
          body: {
            title: todo.title,
            ...(todo.priority ? { priority: todo.priority } : {}),
            ...(todo.due ? { dueAt: todo.due.toISOString() } : {}),
          },
        }),
      ),
    handOver: (body: TaskHandOverBody) =>
      attempt("Failed to hand this over", () => tasksApi.handOver({ body })),
    retry: (task: Task) =>
      attempt("Failed to try again", () =>
        tasksApi.reply({ params: { id: task.id }, body: { text: "Try again." } }),
      ),
    start: (task: Task) =>
      attempt("Failed to start it", () => tasksApi.start({ params: { id: task.id } })),
    dismiss: (task: Task, reason?: DismissReason) =>
      attempt("Failed to dismiss it", () =>
        tasksApi.dismiss({ params: { id: task.id }, body: reason ? { reason } : {} }),
      ),
    seen: async (task: Pick<Task, "id">) => {
      patch(task.id, { unread: false });
      await attempt("Failed to mark it seen", () => tasksApi.seen({ params: { id: task.id } }));
    },
    snooze: (item: { key: string; title: string }, until: Date) => {
      const before = client.getQueryData<TaskHome>(TASKS_KEY);
      const at = until.toISOString();
      client.setQueryData<TaskHome>(TASKS_KEY, (home) => snoozedIn(home, item.key, at));
      const wake = () => {
        client.setQueryData<TaskHome>(TASKS_KEY, (home) => snoozedIn(home, item.key, null));
        void attempt("Failed to bring it back", () =>
          tasksApi.snooze({ body: { key: item.key, until: null } }),
        );
      };
      void attempt("Failed to snooze it", () =>
        tasksApi.snooze({ body: { key: item.key, until: at } }),
      ).then((done) => {
        if (done === null) client.setQueryData(TASKS_KEY, before);
      });
      toast(`Snoozed until ${formatUntil(until.getTime())}`, {
        description: item.title,
        action: { label: "Undo", onClick: wake },
      });
    },
    wake: (key: string) => {
      client.setQueryData<TaskHome>(TASKS_KEY, (home) => snoozedIn(home, key, null));
      void attempt("Failed to bring it back", () =>
        tasksApi.snooze({ body: { key, until: null } }),
      );
    },
    decide: (id: string, taskId: number, body: TaskApprovalBody) =>
      settled(() => tasksApi.decide({ params: { id, taskId }, body })),
    answer: (id: string, taskId: number, body: TaskAnswerBody) =>
      settled(() => tasksApi.answer({ params: { id, taskId }, body })),
  };
}

function snoozedIn(home: TaskHome | undefined, key: string, until: string | null) {
  if (!home) return home;
  return {
    ...home,
    tasks: home.tasks.map((task) =>
      askKey.task(task.id) === key ? { ...task, snoozedUntil: until } : task,
    ),
    asks: home.asks.map((ask) => (ask.key === key ? { ...ask, snoozedUntil: until } : ask)),
    needsYou: Math.max(home.needsYou + (until === null ? 1 : -1), 0),
  };
}

export const formatUntil = (until: number) =>
  new Date(until).toLocaleString(undefined, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export function useTaskActions(): ReturnType<typeof taskActions> {
  const client = useQueryClient();
  return useMemo(() => taskActions(client), [client]);
}
