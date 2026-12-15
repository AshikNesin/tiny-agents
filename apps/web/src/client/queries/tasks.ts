import type { DismissReason } from "../../shared/checkin";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { toast } from "sonner";
import type {
  Task,
  TaskAnswerBody,
  TaskApprovalBody,
  TaskCreateBody,
  TaskHandOverBody,
  TaskReplyBody,
  TaskUpdateBody,
} from "../../shared/api/tasks";
import type { TaskStatus } from "../../shared/machines/task";
import { apiClient } from "@groot/shell/lib/api";
import { TASKS_KEY, tasksApi } from "../lib/tasks-api";
import { DELETE_HOLD_MS, holdDelete, isHeld } from "../lib/held-delete";
import { errorMessage } from "../lib/errors";
import { inboxSections, needsYouCount, type WaitStarts } from "../lib/task-inbox";
import type { CodeHandoff } from "../../shared/api/t3code";
import { onTasksChanged, useBotsStore } from "../store/bots";
import { chatSessions } from "../store/chats";
import { RESOURCE_MUTATION, RESOURCE_QUERY, useResource } from "./resource";
import { useHandoffs, useT3CodeStatus } from "./t3code";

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

export function useTaskMutations() {
  const create = useMutation({
    mutationFn: (input: TaskCreateBody) => tasksApi.create({ body: input }),
    ...RESOURCE_MUTATION,
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: TaskUpdateBody }) =>
      tasksApi.update({ params: { id }, body: input }),
    ...RESOURCE_MUTATION,
  });
  const remove = useMutation({
    mutationFn: (id: string) => tasksApi.remove({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const handOver = useMutation({
    mutationFn: (input: TaskHandOverBody) => tasksApi.handOver({ body: input }),
    ...RESOURCE_MUTATION,
  });
  const reply = useMutation({
    mutationFn: ({ id, ...body }: { id: string } & TaskReplyBody) =>
      tasksApi.reply({ params: { id }, body }),
    ...RESOURCE_MUTATION,
  });
  const withdraw = useMutation({
    mutationFn: ({ id, requestId }: { id: string; requestId: string }) =>
      tasksApi.withdraw({ params: { id, requestId } }),
    ...RESOURCE_MUTATION,
  });
  const stop = useMutation({
    mutationFn: (id: string) => tasksApi.stop({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const decide = useMutation({
    mutationFn: ({ id, taskId, ...body }: { id: string; taskId: number } & TaskApprovalBody) =>
      tasksApi.decide({ params: { id, taskId }, body }),
    ...RESOURCE_MUTATION,
  });
  const answer = useMutation({
    mutationFn: ({ id, taskId, ...body }: { id: string; taskId: number } & TaskAnswerBody) =>
      tasksApi.answer({ params: { id, taskId }, body }),
    ...RESOURCE_MUTATION,
  });
  const start = useMutation({
    mutationFn: (id: string) => tasksApi.start({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const dismiss = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: DismissReason }) =>
      tasksApi.dismiss({ params: { id }, body: reason ? { reason } : {} }),
    ...RESOURCE_MUTATION,
  });
  const move = useMutation({
    mutationFn: ({ id, botId }: { id: string; botId: string }) =>
      tasksApi.move({ params: { id }, body: { botId } }),
    ...RESOURCE_MUTATION,
  });
  return {
    create,
    update,
    remove,
    handOver,
    reply,
    withdraw,
    stop,
    decide,
    answer,
    start,
    dismiss,
    move,
  };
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

function setTaskStatus(tasks: Task[] | undefined, id: string, patch: Partial<Task>) {
  return tasks?.map((task) => (task.id === id ? { ...task, ...patch } : task));
}

function reopenedStatus(task: Pick<Task, "bot">): TaskStatus {
  return task.bot ? "in_progress" : "todo";
}

function reopenedState(task: Task): Task["state"] {
  if (!task.bot) return "todo";
  return task.result ? "review" : "working";
}

function useStatusChange(
  label: string,
  to: (task: Task) => Pick<Task, "status" | "state" | "completedAt">,
): (task: Task) => void {
  const client = useQueryClient();
  return (task: Task) => {
    const before = client.getQueryData<Task[]>(TASKS_KEY);
    const refresh = () => client.invalidateQueries({ queryKey: TASKS_KEY });
    const next = to(task);
    client.setQueryData<Task[]>(TASKS_KEY, (tasks) => setTaskStatus(tasks, task.id, next));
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
      client.setQueryData<Task[]>(TASKS_KEY, (tasks) =>
        setTaskStatus(tasks, task.id, {
          status: task.status,
          state: task.state,
          completedAt: task.completedAt,
        }),
      );
      try {
        await tasksApi.update({ params: { id: task.id }, body: { status: task.status } });
      } catch (error) {
        toast.error(errorMessage(error, "Failed to undo"));
      }
      await refresh();
    };
    toast(label, { action: { label: "Undo", onClick: () => void undo() } });
  };
}

export function useMarkDone(): (task: Task) => void {
  return useStatusChange("Marked done", () => ({
    status: "done",
    state: "done",
    completedAt: new Date().toISOString(),
  }));
}

export function useReopen(): (task: Task) => void {
  return useStatusChange("Reopened", (task) => ({
    status: reopenedStatus(task),
    state: reopenedState(task),
    completedAt: null,
  }));
}

export function useDeleteTask(): (task: Task) => void {
  const client = useQueryClient();
  return (task: Task) => {
    const refresh = () => client.invalidateQueries({ queryKey: TASKS_KEY });
    client.setQueryData<Task[]>(TASKS_KEY, (tasks) => tasks?.filter((row) => row.id !== task.id));
    const hold = holdDelete(heldKey(task.id), (closing) => {
      if (closing) {
        void fetch(apiClient.url(`/tasks/${encodeURIComponent(task.id)}`), {
          method: "DELETE",
          credentials: "include",
          keepalive: true,
        });
        return;
      }
      tasksApi
        .remove({ params: { id: task.id } })
        .catch((error: unknown) => toast.error(errorMessage(error, "Failed to delete the task")))
        .finally(() => void refresh());
    });
    toast("Deleted", {
      description: task.title,
      duration: DELETE_HOLD_MS,
      action: {
        label: "Undo",
        onClick: () => {
          if (hold.undo()) void refresh();
        },
      },
    });
  };
}
