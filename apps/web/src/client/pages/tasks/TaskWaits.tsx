import { useMemo } from "react";
import { ShieldQuestion } from "lucide-react";
import { Button } from "@groot/ui/button";
import type { Task, TaskWait } from "../../../shared/api/tasks";
import { QuestionCard } from "../../components/QuestionCard";
import { type OwnerActions, useOwnerDecision } from "../../lib/owner-actions";
import { useTaskMutations, useTaskThread } from "../../queries/tasks";

export function TaskWaits({
  task,
  waits,
  onChanged,
}: {
  task: Task;
  waits: TaskWait[];
  onChanged: () => Promise<void>;
}) {
  const mutations = useTaskMutations();
  const botName = task.bot?.name ?? "The bot";
  const actions = useMemo<OwnerActions>(
    () => ({
      decideApproval: (taskId, decision) =>
        mutations.decide.mutateAsync({ id: task.id, taskId, decision }),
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
  return waits.map((wait) =>
    wait.kind === "approval" ? (
      <ApprovalCard
        key={wait.taskId}
        wait={wait}
        botName={botName}
        actions={actions}
        onDecided={onChanged}
      />
    ) : (
      <QuestionCard
        key={wait.taskId}
        botName={botName}
        actions={actions}
        call={{
          id: `wait-${wait.taskId}`,
          name: "ask_user",
          args: {},
          status: "awaiting_answer",
          taskId: wait.taskId,
          questions: wait.questions,
        }}
      />
    ),
  );
}

export function TaskWaitsInPlace({
  task,
  onChanged,
}: {
  task: Task;
  onChanged: () => Promise<void>;
}) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const waits = thread.latest?.waits ?? [];
  const changed = async () => {
    await Promise.all([refresh(), onChanged()]);
  };
  if (waits.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 px-4 pb-3 pl-12">
      <TaskWaits task={task} waits={waits} onChanged={changed} />
    </div>
  );
}

function ApprovalCard({
  wait,
  botName,
  actions,
  onDecided,
}: {
  wait: Extract<TaskWait, { kind: "approval" }>;
  botName: string;
  actions: OwnerActions;
  onDecided: () => Promise<void>;
}) {
  const { busy, run } = useOwnerDecision("Failed to send your decision", { settle: false });
  const decide = (decision: "approved" | "denied") =>
    run(async () => {
      await actions.decideApproval(wait.taskId, decision);
      await onDecided();
    }, decision);
  return (
    <div
      role="group"
      aria-label={`${botName} asks to use ${wait.tool}`}
      aria-busy={busy || undefined}
      className="bg-warning/10 flex flex-col gap-2 rounded-xl border p-3"
    >
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <ShieldQuestion className="size-4 shrink-0" aria-hidden />
        {botName} asks to use {wait.tool}
      </p>
      <pre className="text-muted-foreground max-h-32 overflow-auto text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
        {wait.preview}
      </pre>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void decide("approved")}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void decide("denied")}>
          Deny
        </Button>
      </div>
    </div>
  );
}
