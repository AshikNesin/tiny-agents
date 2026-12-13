import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Check, Code2, RotateCcw, Send, ShieldQuestion, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { Button } from "@groot/ui/button";
import { Textarea } from "@groot/ui/textarea";
import { cn } from "@groot/ui/lib/utils";
import type { Task, TaskWait } from "../../../shared/api/tasks";
import { taskStateLabels } from "../../../shared/task-state";
import { MachineStatusBadge } from "../../components/MachineStatusBadge";
import { QuestionCard } from "../../components/QuestionCard";
import { threadPath } from "../../lib/code/api";
import { errorMessage } from "../../lib/errors";
import { Markdown } from "../../lib/markdown";
import { type OwnerActions, useOwnerDecision } from "../../lib/owner-actions";
import { useTaskMutations, useTaskThread } from "../../queries/tasks";

export function TaskDetail({
  task,
  onClose,
  onChanged,
}: {
  task: Task | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  return (
    <Dialog open={!!task} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85dvh] flex-col gap-4 sm:max-w-2xl">
        {task && <TaskDetailBody task={task} onClose={onClose} onChanged={onChanged} />}
      </DialogContent>
    </Dialog>
  );
}

function TaskDetailBody({
  task,
  onClose,
  onChanged,
}: {
  task: Task;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const mutations = useTaskMutations();
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const botName = task.bot?.name ?? "The bot";
  const done = task.status === "done";

  const changed = async () => {
    await Promise.all([refresh(), onChanged()]);
  };

  const actions = useMemo<OwnerActions>(
    () => ({
      decideApproval: (taskId, decision) =>
        mutations.decide.mutateAsync({ id: task.id, taskId, decision }),
      answerQuestions: (taskId, answers) =>
        mutations.answer.mutateAsync({
          id: task.id,
          taskId,
          ...(answers ? { answers } : { dismissed: true }),
        }),
    }),
    [mutations.decide, mutations.answer, task.id],
  );

  const send = async () => {
    const text = reply.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await mutations.reply.mutateAsync({ id: task.id, text });
      setReply("");
      await changed();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to send your reply"));
    } finally {
      setSending(false);
    }
  };

  const setStatus = async (status: "done" | "in_progress") => {
    try {
      await mutations.update.mutateAsync({ id: task.id, input: { status } });
      await onChanged();
      if (status === "done") onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update the task"));
    }
  };

  const remove = async () => {
    try {
      await mutations.remove.mutateAsync(task.id);
      onClose();
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete the task"));
    }
  };

  const messages = thread.latest?.messages ?? [];
  const waits = thread.latest?.waits ?? [];

  return (
    <>
      <DialogHeader>
        <DialogTitle className="[overflow-wrap:anywhere]">{task.title}</DialogTitle>
        <DialogDescription className="flex flex-wrap items-center gap-2">
          <MachineStatusBadge status={task.state} labels={taskStateLabels} />
          {task.bot && (
            <Link to={`/chats/${task.bot.id}`} className="hover:text-foreground underline">
              {task.bot.name}
            </Link>
          )}
          {task.waitingFor && <span>Waiting on {task.waitingFor}</span>}
        </DialogDescription>
      </DialogHeader>

      {task.code.length > 0 && (
        <ul role="list" aria-label="Code for this task" className="flex flex-col gap-1">
          {task.code.map((run) => (
            <li key={run.threadId}>
              <Link
                to={threadPath(run.threadId)}
                className="hover:bg-muted/40 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
              >
                <Code2 className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{run.title}</span>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {run.running ? "Running" : "Finished"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {task.trouble && (
        <p role="alert" className="bg-destructive/10 rounded-lg px-3 py-2 text-sm">
          {task.trouble}
        </p>
      )}

      <div
        aria-label="Task thread"
        className="flex min-h-24 flex-1 flex-col gap-3 overflow-y-auto pr-1"
      >
        {thread.status === "loading" ? (
          <p className="text-muted-foreground py-6 text-center text-sm">Loading…</p>
        ) : thread.status === "failed" && messages.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">{thread.loadError}</p>
        ) : (
          messages.map((message) =>
            message.role === "user" ? (
              <p
                key={message.id}
                className="bg-muted ml-auto max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]"
              >
                {message.text}
              </p>
            ) : (
              <div
                key={message.id}
                className={cn(
                  "min-w-0 text-sm [overflow-wrap:anywhere]",
                  message.failed && "text-destructive",
                )}
              >
                <Markdown>{message.text}</Markdown>
              </div>
            ),
          )
        )}
        {waits.map((wait) =>
          wait.kind === "approval" ? (
            <ApprovalCard
              key={wait.taskId}
              wait={wait}
              botName={botName}
              actions={actions}
              onDecided={changed}
            />
          ) : (
            <QuestionCard
              key={wait.taskId}
              botName={botName}
              actions={{
                ...actions,
                answerQuestions: async (taskId, answers) => {
                  await actions.answerQuestions(taskId, answers);
                  await changed();
                },
              }}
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
        )}
        {thread.latest?.busy && waits.length === 0 && (
          <p className="text-muted-foreground text-sm" aria-live="polite">
            {botName} is working…
          </p>
        )}
      </div>

      {task.bot && task.conversationId && (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Textarea
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
            rows={2}
            placeholder={done ? `Reply to reopen it with ${botName}` : `Reply to ${botName}`}
            aria-label="Reply on this task"
          />
          <Button type="submit" disabled={!reply.trim() || sending} aria-label="Send reply">
            <Send className="size-4" />
          </Button>
        </form>
      )}

      <DialogFooter className="sm:justify-between">
        <Button variant="ghost" className="text-destructive" onClick={() => void remove()}>
          <Trash2 className="size-4" /> Delete
        </Button>
        {done ? (
          <Button variant="outline" onClick={() => void setStatus("in_progress")}>
            <RotateCcw className="size-4" /> Reopen
          </Button>
        ) : (
          <Button onClick={() => void setStatus("done")}>
            <Check className="size-4" /> Mark done
          </Button>
        )}
      </DialogFooter>
    </>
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
