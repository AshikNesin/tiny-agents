import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import type { Task } from "../../../shared/api/tasks";
import {
  OwnerActionsProvider,
  type OwnerActions,
  useHttpOwnerActions,
} from "../../lib/owner-actions";
import { chatSessions } from "../../store/chats";
import { tasksApi } from "../../lib/tasks-api";
import { openWaits, type OpenWait } from "../../lib/tool-call-view";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useTaskMutations, useTaskThread } from "../../queries/tasks";
import { HandoffSummary } from "../../components/HandoffSummary";
import { ToolRow } from "../../components/chat-message/ToolRow";
import { useAimApprovals } from "../../lib/approval-keys";

export function useTaskOwnerActions(
  task: Task,
  onChanged: () => Promise<void>,
  onResolved?: (taskId: number) => void,
): OwnerActions {
  const mutations = useTaskMutations();
  return useMemo<OwnerActions>(
    () => ({
      decideApproval: async (taskId, decision, options = {}) => {
        await mutations.decide.mutateAsync({ id: task.id, taskId, decision, ...options });
        onResolved?.(taskId);
        await onChanged();
      },
      answerQuestions: async (taskId, answers) => {
        await mutations.answer.mutateAsync({
          id: task.id,
          taskId,
          ...(answers ? { answers } : { dismissed: true }),
        });
        onResolved?.(taskId);
        await onChanged();
      },
      approvalIntent: (taskId) => tasksApi.approvalIntent({ params: { id: task.id, taskId } }),
    }),
    [mutations.decide, mutations.answer, task.id, onChanged, onResolved],
  );
}

function WaitsSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex flex-col gap-2 border-t border-border/60 bg-muted/20 px-3.5 py-2.5"
    >
      <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
      <div className="h-7 w-40 animate-pulse rounded-md bg-muted" />
    </div>
  );
}

export function TaskWaitsInPlace({
  task,
  onChanged,
  aimed = false,
}: {
  task: Task;
  onChanged: () => Promise<void>;
  aimed?: boolean;
}) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const [resolvedIds, setResolvedIds] = useState<number[]>([]);
  const markResolved = useMemo(
    () => (taskId: number) =>
      setResolvedIds((current) => (current.includes(taskId) ? current : [...current, taskId])),
    [],
  );
  const changed = useMemo(
    () => async () => {
      await Promise.all([refresh(), onChanged()]);
    },
    [refresh, onChanged],
  );
  const taskActions = useTaskOwnerActions(task, changed, markResolved);
  const actions = useMemo(
    () => ({ ...taskActions, skipHint: "Or open the task and reply to skip these questions." }),
    [taskActions],
  );
  const open = openWaits(thread.latest?.messages ?? [], resolvedIds);
  const openHandoffs = task.code.filter((handoff) => handoff.status === "needs_user");
  const hasExpectedWaits = task.waits.approvals + task.waits.questions > 0;

  if (open.length === 0 && openHandoffs.length === 0) {
    if (thread.status === "loading" && hasExpectedWaits) return <WaitsSkeleton />;
    return null;
  }

  return (
    <WaitCards
      calls={open}
      handoffs={openHandoffs}
      actions={actions}
      botName={task.bot?.name ?? "The bot"}
      aimed={aimed}
    />
  );
}

export function BotWaitsInPlace({
  botId,
  botName,
  aimed = false,
}: {
  botId: string;
  botName: string;
  aimed?: boolean;
}) {
  const session = useStore(chatSessions.store, (s) => s.sessions[botId]);
  useEffect(() => {
    chatSessions.open(botId, null);
    return () => chatSessions.close(botId);
  }, [botId]);
  const http = useHttpOwnerActions(botId);
  const actions = useMemo(
    () => ({ ...http, skipHint: "Or open the chat and reply to skip these questions." }),
    [http],
  );
  const open = openWaits(session?.messages ?? []);
  if (!session?.loaded && !session?.messages.length) return <WaitsSkeleton />;
  return <WaitCards calls={open} handoffs={[]} actions={actions} botName={botName} aimed={aimed} />;
}

function WaitCards({
  calls,
  handoffs,
  actions,
  botName,
  aimed,
}: {
  calls: OpenWait[];
  handoffs: Task["code"];
  actions: OwnerActions;
  botName: string;
  aimed: boolean;
}) {
  const labels = useToolLabels();
  const approvals = useMemo(
    () =>
      aimed
        ? calls.flatMap((call) => (call.status === "awaiting_approval" ? [call.taskId] : []))
        : [],
    [aimed, calls],
  );
  useAimApprovals(approvals);
  if (calls.length === 0 && handoffs.length === 0) return null;
  return (
    <OwnerActionsProvider actions={actions}>
      <div className="flex flex-col divide-y divide-border/60 border-t border-border/60 bg-muted/20">
        {calls.map((call) => (
          <div key={call.id} className="min-w-0 px-3.5 py-2.5">
            <ToolRow call={call} labels={labels} botName={botName} variant="inline" />
          </div>
        ))}
        {handoffs.map((handoff) => (
          <div key={handoff.id} className="min-w-0 px-3.5 py-2.5">
            <HandoffSummary handoff={handoff} actions compact />
          </div>
        ))}
      </div>
    </OwnerActionsProvider>
  );
}
