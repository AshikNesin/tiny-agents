import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Check, Code2, RotateCcw, Send, ShieldQuestion, Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { Textarea } from "@groot/ui/textarea";
import { cn } from "@groot/ui/lib/utils";
import type { Task, TaskWait } from "../../../shared/api/tasks";
import { taskStateLabels } from "../../../shared/task-state";
import { MachineStatusBadge } from "../../components/MachineStatusBadge";
import { QuestionCard } from "../../components/QuestionCard";
import { errorMessage } from "../../lib/errors";
import { Markdown } from "../../lib/markdown";
import { type OwnerActions, useOwnerDecision } from "../../lib/owner-actions";
import { toolLabel } from "../../lib/tool-call-text";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useTaskInbox, useTaskMutations, useTaskThread } from "../../queries/tasks";
import { TaskCode } from "./TaskCode";

const THREAD = "thread";

export function TaskPage() {
  const { id } = useParams();
  const { resource } = useTaskInbox();
  const task = resource.latest?.find((row) => row.id === id);
  if (task) return <TaskView key={task.id} task={task} onChanged={resource.refresh} />;
  return (
    <div className="flex h-full items-center justify-center p-6">
      {resource.status === "loading" ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : (
        <EmptyState
          icon={Check}
          title="This task is gone"
          description={resource.loadError ?? "It was deleted, or the link is wrong."}
          action={
            <Button variant="outline" render={<Link to="/tasks" />}>
              Back to Home
            </Button>
          }
        />
      )}
    </div>
  );
}

function TaskView({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const navigate = useNavigate();
  const mutations = useTaskMutations();
  const [view, setView] = useState(THREAD);
  const done = task.status === "done";
  const run = task.code.find((code) => code.threadId === view);

  const setStatus = async (status: "done" | "in_progress") => {
    try {
      await mutations.update.mutateAsync({ id: task.id, input: { status } });
      await onChanged();
      if (status === "done") navigate("/tasks");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update the task"));
    }
  };

  const remove = async () => {
    try {
      await mutations.remove.mutateAsync(task.id);
      navigate("/tasks");
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete the task"));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5">
        <Link
          to="/tasks"
          aria-label="Back to Home"
          className="text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-medium">{task.title}</h1>
          <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
            <MachineStatusBadge status={task.state} labels={taskStateLabels} />
            {task.bot && (
              <Link to={`/chats/${task.bot.id}`} className="hover:text-foreground underline">
                {task.bot.name}
              </Link>
            )}
            {task.waitingFor && <span>Waiting on {task.waitingFor}</span>}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          aria-label="Delete task"
          onClick={() => void remove()}
        >
          <Trash2 className="size-4" />
        </Button>
        {done ? (
          <Button variant="outline" size="sm" onClick={() => void setStatus("in_progress")}>
            <RotateCcw className="size-4" /> Reopen
          </Button>
        ) : (
          <Button size="sm" onClick={() => void setStatus("done")}>
            <Check className="size-4" /> Mark done
          </Button>
        )}
      </header>

      {task.code.length > 0 && (
        <div
          role="tablist"
          aria-label="Parts of this task"
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b px-3 py-1.5"
        >
          {[{ key: THREAD, label: "Thread", running: false }]
            .concat(
              task.code.map((code) => ({
                key: code.threadId,
                label: code.title,
                running: code.running,
              })),
            )
            .map((part) => (
              <button
                key={part.key}
                type="button"
                role="tab"
                aria-selected={(run?.threadId ?? THREAD) === part.key}
                onClick={() => setView(part.key)}
                className={cn(
                  "inline-flex max-w-64 shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium",
                  (run?.threadId ?? THREAD) === part.key
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {part.key !== THREAD && <Code2 className="size-3.5 shrink-0" aria-hidden />}
                <span className="truncate">{part.label}</span>
                {part.running && <span className="text-info shrink-0">Running</span>}
              </button>
            ))}
        </div>
      )}

      <div className="min-h-0 flex-1">
        {run ? (
          <TaskCode key={run.threadId} threadId={run.threadId} />
        ) : (
          <TaskThread task={task} onChanged={onChanged} />
        )}
      </div>
    </div>
  );
}

function TaskThread({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const mutations = useTaskMutations();
  const labels = useToolLabels();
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

  const messages = thread.latest?.messages ?? [];
  const waits = thread.latest?.waits ?? [];

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col gap-3 px-4 py-3">
      {task.trouble && (
        <p role="alert" className="bg-destructive/10 shrink-0 rounded-lg px-3 py-2 text-sm">
          {task.trouble}
        </p>
      )}

      <div aria-label="Task thread" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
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
                {message.tools.length > 0 && (
                  <p className="text-muted-foreground mb-1 text-xs">
                    {message.tools.map((tool) => toolLabel(labels, tool)).join(" · ")}
                  </p>
                )}
                {message.text && <Markdown>{message.text}</Markdown>}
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
          className="flex shrink-0 items-end gap-2"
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
