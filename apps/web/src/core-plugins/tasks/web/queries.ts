import type { DismissReason } from "../../../shared/checkin";
import { useEffect, useMemo, useState } from "react";
import { type QueryClient, useQueries, useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { toast } from "sonner";
import type {
  Task,
  TaskAnswerBody,
  TaskApprovalBody,
  TaskHandOverBody,
  TaskUpdateBody,
} from "../contract";
import type { TaskStatus } from "../../../shared/machines/task";
import { TASKS_KEY, tasksApi } from "./tasks-api";
import { isHeld, undoableDelete } from "../../../client/lib/held-delete";
import { errorMessage } from "../../../client/lib/errors";
import type { QuickTask } from "./task-quick-add";
import { taskState } from "../../../shared/task-state";
import { inboxSections, needsYouCount, type WaitStarts } from "./task-inbox";
import type { CodeHandoff } from "../../t3code/contract";
import { onTasksChanged, useBotsStore } from "../../../client/store/bots";
import { chatSessions } from "../../../client/store/chats";
import { RESOURCE_QUERY, useResource } from "../../../client/queries/resource";
import { useHandoffs, useT3CodeStatus } from "../../t3code/web/public";

const BUSY_POLL_MS = 3_000;
const NO_HANDOFFS: readonly CodeHandoff[] = [];

const heldKey = (id: string) => `task:${id}`;

const listShown = async () => (await tasksApi.list()).filter((task) => !isHeld(heldKey(task.id)));

function useTasks(enabled = true) {
  const resource = useResource(TASKS_KEY, listShown, "Failed to load tasks", {
    enabled,
  });
  const { refresh } = resource;
  useEffect(() => onTasksChanged(() => void refresh()), [refresh]);
  return resource;
}

const WAIT_STARTS: WaitStarts = new Map();

export function useTaskInbox(enabled = true) {
  const resource = useTasks(enabled);
  const bots = useBotsStore((s) => s.bots);
  const handoffs = useHandoffs(enabled).latest ?? NO_HANDOFFS;
  const t3code = useT3CodeStatus(enabled).latest;
  const signInAt = t3code?.problem === "sign_in" ? (t3code.checkedAt ?? "") : null;
  const tasks = resource.latest;
  const sections = useMemo(
    () =>
      inboxSections(
        tasks ?? [],
        bots,
        handoffs,
        signInAt === null ? null : { at: signInAt },
        WAIT_STARTS,
      ),
    [tasks, bots, handoffs, signInAt],
  );
  return { resource, sections, needsYou: needsYouCount(sections) };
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
  const tasks = useTasks(enabled).latest;
  return useMemo(() => {
    const ids = (tasks ?? []).flatMap((task) =>
      task.state === "working" && task.bot ? [task.bot.id] : [],
    );
    return ids.length === 0 ? NO_BOTS : new Set(ids);
  }, [tasks]);
}

export const usePaletteTasks = (enabled: boolean) => useTasks(enabled).latest;

const TASKS_PREFIX = ["tasks"] as const;

function patchTask(tasks: Task[] | undefined, id: string, patch: Partial<Task>) {
  return tasks?.map((task) => (task.id === id ? { ...task, ...patch } : task));
}

function reopenedStatus(task: Pick<Task, "bot">): TaskStatus {
  return task.bot ? "in_progress" : "todo";
}

function reopenedState(task: Task): Task["state"] {
  return taskState({ ...task, assigned: task.bot !== null, status: reopenedStatus(task) }, false);
}

function taskActions(client: QueryClient) {
  const refresh = () => client.invalidateQueries({ queryKey: TASKS_PREFIX });
  const patch = (id: string, change: Partial<Task>) =>
    client.setQueryData<Task[]>(TASKS_KEY, (tasks) => patchTask(tasks, id, change));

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

  const changeStatus =
    (label: string, to: (task: Task) => Pick<Task, "status" | "state" | "completedAt">) =>
    (task: Task) => {
      const before = client.getQueryData<Task[]>(TASKS_KEY);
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
        patch(task.id, { status: task.status, state: task.state, completedAt: task.completedAt });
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
      state: "done",
      completedAt: new Date().toISOString(),
    })),
    reopen: changeStatus("Reopened", (task) => ({
      status: reopenedStatus(task),
      state: reopenedState(task),
      completedAt: null,
    })),
    markAllDone: (tasks: readonly Task[]) => {
      if (tasks.length === 0) return;
      const before = client.getQueryData<Task[]>(TASKS_KEY);
      const setStatus = (task: Task, status: TaskStatus) =>
        tasksApi.update({ params: { id: task.id }, body: { status } });
      const completedAt = new Date().toISOString();
      for (const task of tasks) patch(task.id, { status: "done", state: "done", completedAt });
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
        for (const task of tasks) {
          patch(task.id, { status: task.status, state: task.state, completedAt: task.completedAt });
        }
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
          client.setQueryData<Task[]>(TASKS_KEY, (tasks) =>
            tasks?.filter((row) => row.id !== task.id),
          ),
        remove: (options) => tasksApi.remove({ params: { id: task.id }, ...options }),
        failed: "Failed to delete the task",
        refresh: () => void refresh(),
      }),
    save: async (task: Task, input: TaskUpdateBody) => {
      const before = client.getQueryData<Task[]>(TASKS_KEY);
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
    start: (task: Task) =>
      attempt("Failed to start it", () => tasksApi.start({ params: { id: task.id } })),
    dismiss: (task: Task, reason?: DismissReason) =>
      attempt("Failed to dismiss it", () =>
        tasksApi.dismiss({ params: { id: task.id }, body: reason ? { reason } : {} }),
      ),
    decide: (id: string, taskId: number, body: TaskApprovalBody) =>
      settled(() => tasksApi.decide({ params: { id, taskId }, body })),
    answer: (id: string, taskId: number, body: TaskAnswerBody) =>
      settled(() => tasksApi.answer({ params: { id, taskId }, body })),
  };
}

export function useTaskActions(): ReturnType<typeof taskActions> {
  const client = useQueryClient();
  return useMemo(() => taskActions(client), [client]);
}
