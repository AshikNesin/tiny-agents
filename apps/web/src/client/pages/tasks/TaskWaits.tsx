import { useMemo } from "react";
import type { Task } from "../../../shared/api/tasks";
import { ToolRow } from "../../components/chat-message/ToolRow";
import { OwnerActionsProvider, type OwnerActions } from "../../lib/owner-actions";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useTaskMutations, useTaskThread } from "../../queries/tasks";

export function useTaskOwnerActions(task: Task, onChanged: () => Promise<void>): OwnerActions {
  const mutations = useTaskMutations();
  return useMemo<OwnerActions>(
    () => ({
      decideApproval: async (taskId, decision, options = {}) => {
        await mutations.decide.mutateAsync({ id: task.id, taskId, decision, ...options });
        await onChanged();
      },
      answerQuestions: async (taskId, answers) => {
        await mutations.answer.mutateAsync({
          id: task.id,
          taskId,
          ...(answers ? { answers } : { dismissed: true }),
        });
        await onChanged();
      },
    }),
    [mutations.decide, mutations.answer, task.id, onChanged],
  );
}

const WAITING = new Set(["awaiting_approval", "awaiting_answer"]);

export function TaskWaitsInPlace({
  task,
  onChanged,
}: {
  task: Task;
  onChanged: () => Promise<void>;
}) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const changed = useMemo(
    () => async () => {
      await Promise.all([refresh(), onChanged()]);
    },
    [refresh, onChanged],
  );
  const taskActions = useTaskOwnerActions(task, changed);
  const actions = useMemo(
    () => ({ ...taskActions, skipHint: "Or open the task and reply to skip these questions." }),
    [taskActions],
  );
  const labels = useToolLabels();
  const open = (thread.latest?.messages ?? []).flatMap((message) =>
    (message.toolCalls ?? []).filter((call) => WAITING.has(call.status)),
  );
  if (open.length === 0) return null;
  const botName = task.bot?.name ?? "The bot";
  return (
    <OwnerActionsProvider actions={actions}>
      <li className="flex list-none flex-col gap-2 px-4 pb-3 pl-12">
        {open.map((call) => (
          <ToolRow key={call.id} call={call} labels={labels} botName={botName} />
        ))}
      </li>
    </OwnerActionsProvider>
  );
}
