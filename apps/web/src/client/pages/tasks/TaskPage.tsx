import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Check, Code2, RotateCcw, Send, Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { EmptyState } from "@groot/ui/empty-state";
import { Textarea } from "@groot/ui/textarea";
import { cn } from "@groot/ui/lib/utils";
import type { Task } from "../../../shared/api/tasks";
import { CODE_ENGINES, taskStateLabels, type CodeEngine } from "../../../shared/task-state";
import { MachineStatusBadge } from "../../components/MachineStatusBadge";
import { errorMessage } from "../../lib/errors";
import { Markdown } from "../../lib/markdown";
import { toolLabel } from "../../lib/tool-call-text";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useTaskInbox, useTaskMutations, useTaskThread } from "../../queries/tasks";
import { chatBots, useBotsStore } from "../../store/bots";
import { originLine } from "../../lib/task-inbox";
import { TaskCode } from "./TaskCode";
import { TaskWaits } from "./TaskWaits";
import { WatchHook } from "./WatchHook";

const THREAD = "thread";

const ENGINE_LABELS: Record<CodeEngine, string> = {
  auto: "Code: bot picks",
  here: "Code: here",
  t3: "Code: T3 Code",
};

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

  const allBots = useBotsStore((state) => state.bots);
  const others = chatBots(allBots, true).filter((bot) => bot.id !== task.bot?.id);
  const move = async (botId: string) => {
    try {
      const moved = await mutations.move.mutateAsync({ id: task.id, botId });
      await onChanged();
      toast.success(`Moved to ${moved.bot?.name ?? "the other bot"}`);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to move the task"));
    }
  };

  const setEngine = async (codeEngine: CodeEngine) => {
    try {
      await mutations.update.mutateAsync({ id: task.id, input: { codeEngine } });
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to change where code runs"));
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
            <span>{originLine(task)}</span>
          </p>
        </div>
        {task.bot && others.length > 0 && (
          <Select value="" onValueChange={(botId: string) => void move(botId)}>
            <SelectTrigger aria-label="Move to another bot" className="h-8 w-auto text-xs">
              <SelectValue placeholder="Move to…" />
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-72">
              {others.map((bot) => (
                <SelectItem key={bot.id} value={bot.id}>
                  {bot.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {task.bot && (
          <Select
            value={task.codeEngine}
            onValueChange={(engine: string) => void setEngine(engine as CodeEngine)}
          >
            <SelectTrigger aria-label="Where code runs" className="h-8 w-auto text-xs">
              <SelectValue>{ENGINE_LABELS[task.codeEngine]}</SelectValue>
            </SelectTrigger>
            <SelectContent position="popper">
              {CODE_ENGINES.map((engine) => (
                <SelectItem key={engine} value={engine}>
                  {ENGINE_LABELS[engine]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {task.origin === "watch" && <WatchHook taskId={task.id} />}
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
          {[{ key: THREAD, label: "Thread", running: false, attention: null as string | null }]
            .concat(
              task.code.map((code) => ({
                key: code.threadId,
                label: code.title,
                running: code.running,
                attention: code.attention,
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
                {part.attention ? (
                  <span className="text-warning shrink-0" title={part.attention}>
                    Needs you
                  </span>
                ) : (
                  part.running && <span className="text-info shrink-0">Running</span>
                )}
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
        <TaskWaits task={task} waits={waits} onChanged={changed} />
        {thread.latest?.busy && waits.length === 0 && (
          <p className="text-muted-foreground text-sm" aria-live="polite">
            {botName} is working…
          </p>
        )}
      </div>

      {task.bot && (task.conversationId || task.trouble) && (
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
            placeholder={
              done
                ? `Reply to reopen it with ${botName}`
                : task.conversationId
                  ? `Reply to ${botName}`
                  : `Tell ${botName} what to do about it`
            }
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
