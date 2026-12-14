import type { DismissReason } from "../../shared/checkin";
import { useEffect, useMemo } from "react";
import { useMutation } from "@tanstack/react-query";
import type {
  TaskAnswerBody,
  TaskApprovalBody,
  TaskCreateBody,
  TaskHandOverBody,
  TaskReplyBody,
  TaskUpdateBody,
} from "../../shared/api/tasks";
import { tasksApi } from "../lib/tasks-api";
import { inboxSections, needsYouCount } from "../lib/task-inbox";
import type { ThreadSummary } from "../lib/code/api";
import { codeKeys } from "../lib/code/keys";
import { reviewsApi } from "../lib/reviews-api";
import type { PullReviewView } from "../../shared/api/reviews";
import { onTasksChanged, useBotsStore } from "../store/bots";
import { useCodeAvailable, useCodeStore } from "../store/code";
import { RESOURCE_MUTATION, useResource } from "./resource";

const TASKS_KEY = ["tasks", "list"] as const;
const BUSY_POLL_MS = 3_000;
const NO_THREADS: readonly ThreadSummary[] = [];
const NO_REVIEWS: readonly PullReviewView[] = [];

function useTasks(enabled = true) {
  const resource = useResource(TASKS_KEY, () => tasksApi.list(), "Failed to load tasks", {
    enabled,
  });
  const { refresh } = resource;
  useEffect(() => onTasksChanged(() => void refresh()), [refresh]);
  return resource;
}

export function useTaskInbox(enabled = true) {
  const resource = useTasks(enabled);
  const bots = useBotsStore((s) => s.bots);
  const threads = useCodeStore((s) => s.threads) ?? NO_THREADS;
  const withCode = useCodeAvailable() && enabled;
  const reviews =
    useResource(codeKeys.reviews(), () => reviewsApi.list(), "Could not load your reviews.", {
      enabled: withCode,
    }).latest ?? NO_REVIEWS;
  const tasks = resource.latest;
  const sections = useMemo(
    () => inboxSections(tasks ?? [], bots, threads, withCode ? reviews : NO_REVIEWS),
    [tasks, bots, threads, reviews, withCode],
  );
  return { resource, sections, needsYou: needsYouCount(sections) };
}

export function useTaskThread(id: string) {
  const resource = useResource(
    ["tasks", "thread", id],
    () => tasksApi.thread({ params: { id } }),
    "Failed to load the task's thread",
    { refetchInterval: (query) => (query.state.data?.busy ? BUSY_POLL_MS : false) },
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
  return { create, update, remove, handOver, reply, stop, decide, answer, start, dismiss, move };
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
