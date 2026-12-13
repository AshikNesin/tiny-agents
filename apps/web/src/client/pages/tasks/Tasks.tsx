import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowUp,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Circle,
  Code2,
  Eye,
  Flag,
  GitPullRequest,
  Lightbulb,
  ListTodo,
  MessageSquare,
} from "lucide-react";
import { Button } from "@groot/ui/button";
import { Textarea } from "@groot/ui/textarea";
import { EmptyState } from "@groot/ui/empty-state";
import { Card } from "@groot/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { cn } from "@groot/ui/lib/utils";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { Task, TaskHandOver } from "../../../shared/api/tasks";
import { taskStateLabels } from "../../../shared/task-state";
import { statusTextClass } from "../../components/MachineStatusBadge";
import { threadPath } from "../../lib/code/api";
import { statusLine } from "../../lib/code/list";
import { reviewPath } from "../../lib/code/projects";
import { errorMessage } from "../../lib/errors";
import {
  botLine,
  reviewLine,
  taskLine,
  type InboxRow,
  type InboxSection,
} from "../../lib/task-inbox";
import { parseQuickTask } from "../../lib/task-quick-add";
import { briefOf } from "../../../shared/brief";
import { DISMISS_REASONS, type DismissReason } from "../../../shared/checkin";
import { useRoutineList } from "../../queries/routines";
import { useTaskInbox, useTaskMutations } from "../../queries/tasks";
import { chatBots, useBotsStore } from "../../store/bots";
import { TaskEditor } from "./TaskEditor";
import { TaskScheduled, scheduledFor } from "./TaskScheduled";
import { TaskWaitsInPlace } from "./TaskWaits";
import { formatDue } from "./task-dates";

type Tab = "inbox" | "scheduled" | "done";

const ANY_BOT = "any";

const ROUTED_TEXT: Record<TaskHandOver["routed"], (bot: string) => string> = {
  chosen: (bot) => `Handed to ${bot}`,
  matched: (bot) => `Handed to ${bot}, the closest match`,
  fallback: (bot) => `No bot matched, so ${bot} took it`,
};

function onlyBot(sections: InboxSection[], botId: string | null): InboxSection[] {
  if (!botId) return sections;
  return sections.flatMap((section) => {
    const rows = section.rows.filter((row) =>
      row.kind === "task"
        ? row.task.bot?.id === botId
        : row.kind === "bot"
          ? row.bot.id === botId
          : false,
    );
    return rows.length > 0 ? [{ ...section, rows }] : [];
  });
}

const ROW = "hover:bg-muted/40 flex items-start gap-3 px-4 py-3";

export function Tasks() {
  const [params, setParams] = useSearchParams();
  const only = params.get("bot");
  const navigate = useNavigate();
  const { resource, sections: allSections } = useTaskInbox();
  const { refresh } = resource;
  const mutations = useTaskMutations();
  const allBots = useBotsStore((s) => s.bots);
  const bots = useMemo(() => chatBots(allBots, true), [allBots]);
  const [tab, setTab] = useState<Tab>("inbox");
  const [text, setText] = useState("");
  const [botId, setBotId] = useState(ANY_BOT);
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const tasks = resource.latest;
  const sections = useMemo(() => onlyBot(allSections, only), [allSections, only]);
  const done = useMemo(
    () =>
      (tasks ?? [])
        .filter((task) => task.state === "done" && (!only || task.bot?.id === only))
        .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")),
    [tasks, only],
  );
  const open = tasks?.find((task) => task.id === openId) ?? null;
  const show = (id: string) => {
    const task = tasks?.find((row) => row.id === id);
    if (task && (task.bot || task.conversationId)) navigate(`/tasks/${id}`);
    else setOpenId(id);
  };
  const scheduled = scheduledFor(useRoutineList().latest, only);
  const inboxCount = sections.reduce((count, section) => count + section.rows.length, 0);

  const handOver = async () => {
    const request = text.trim();
    if (!request || busy) return;
    setBusy(true);
    try {
      const { task, routed, alternative } = await mutations.handOver.mutateAsync({
        text: request,
        ...(only ? { botId: only } : botId === ANY_BOT ? {} : { botId }),
        ...(watching ? { watch: true } : {}),
      });
      setText("");
      setWatching(false);
      await refresh();
      toast.success(ROUTED_TEXT[routed](task.bot?.name ?? "a bot"), {
        description: task.title,
        action: { label: "Open", onClick: () => navigate(`/tasks/${task.id}`) },
        ...(alternative
          ? {
              cancel: {
                label: `Move to ${alternative.name}`,
                onClick: () => void moveTo(task.id, alternative.id, alternative.name),
              },
            }
          : {}),
      });
    } catch (error) {
      toast.error(errorMessage(error, "Failed to hand this over"));
    } finally {
      setBusy(false);
    }
  };

  const moveTo = async (id: string, botId: string, name: string) => {
    try {
      await mutations.move.mutateAsync({ id, botId });
      await refresh();
      toast.success(`Moved to ${name}`);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to move the task"));
    }
  };

  const addOwn = async () => {
    const parsed = parseQuickTask(text.trim());
    if (!parsed.title || busy) return;
    setBusy(true);
    try {
      await mutations.create.mutateAsync({
        title: parsed.title,
        ...(parsed.priority ? { priority: parsed.priority } : {}),
        ...(parsed.due ? { dueAt: parsed.due.toISOString() } : {}),
      });
      setText("");
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to add the to-do"));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (task: Task) => {
    const status = task.status === "done" ? "todo" : "done";
    try {
      await mutations.update.mutateAsync({ id: task.id, input: { status } });
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update the task"));
    }
  };

  const startSuggested = async (task: Task) => {
    try {
      await mutations.start.mutateAsync(task.id);
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to start it"));
    }
  };

  const dismiss = async (task: Task, reason?: DismissReason) => {
    try {
      await mutations.dismiss.mutateAsync({ id: task.id, ...(reason ? { reason } : {}) });
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to dismiss it"));
    }
  };

  const brief = useMemo(() => briefOf(tasks ?? [], Date.now()), [tasks]);
  const suggestions = { onStart: startSuggested, onDismiss: dismiss };

  const remove = async (id: string) => {
    try {
      await mutations.remove.mutateAsync(id);
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete the task"));
    }
  };

  return (
    <PageLayout
      title="Home"
      description="Hand work to your bots and see what needs you."
      maxWidth="4xl"
    >
      <Card className="p-3">
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void handOver();
          }}
        >
          <Textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handOver();
              }
            }}
            rows={2}
            maxLength={8000}
            placeholder={watching ? "What should a bot keep an eye on?" : "What do you want done?"}
            aria-label="What do you want done?"
            className="resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Select value={only ?? botId} onValueChange={setBotId} disabled={only !== null}>
              <SelectTrigger aria-label="Who takes it" className="h-8 w-auto max-w-56 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" className="max-h-72">
                <SelectItem value={ANY_BOT}>Pick a bot for me</SelectItem>
                {bots.map((bot) => (
                  <SelectItem key={bot.id} value={bot.id}>
                    {bot.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant={watching ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={watching}
              title="The bot looks a few times a day and tells you only what is new"
              onClick={() => setWatching((on) => !on)}
            >
              <Eye className="size-4" /> Keep watching
            </Button>
            {!watching && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto"
                disabled={!text.trim() || busy}
                onClick={() => void addOwn()}
              >
                Add as my own to-do
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              className={cn(watching && "ml-auto")}
              disabled={!text.trim() || busy}
            >
              <ArrowUp className="size-4" /> {watching ? "Start watching" : "Hand over"}
            </Button>
          </div>
        </form>
      </Card>

      {brief && !only && (
        <p aria-label="Brief" className="text-muted-foreground px-1 text-sm">
          {brief}
        </p>
      )}

      {bots.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show one bot">
          {[{ id: null as string | null, name: "All bots" }, ...bots].map((bot) => (
            <button
              key={bot.id ?? "all"}
              type="button"
              aria-pressed={only === bot.id}
              onClick={() => setParams(bot.id ? { bot: bot.id } : {}, { replace: true })}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-xs",
                only === bot.id
                  ? "bg-foreground text-background border-transparent"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {bot.name}
            </button>
          ))}
        </div>
      )}

      <div role="tablist" aria-label="Task filters" className="bg-muted flex gap-1 rounded-lg p-1">
        {(
          [
            ["inbox", "Inbox", inboxCount],
            ["scheduled", "Scheduled", scheduled.length],
            ["done", "Done", done.length],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "flex-1 rounded-md px-3 py-1.5 text-sm font-medium",
              tab === key
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            <span className="text-muted-foreground ml-1.5 text-xs">{count}</span>
          </button>
        ))}
      </div>

      {resource.status === "failed" && !tasks ? (
        <EmptyState
          icon={ListTodo}
          title="Couldn't load tasks"
          description={resource.loadError}
          variant="destructive"
          action={
            <Button variant="outline" onClick={() => void refresh()}>
              Retry
            </Button>
          }
        />
      ) : resource.status === "loading" ? (
        <p className="text-muted-foreground py-8 text-center text-sm">Loading…</p>
      ) : tab === "scheduled" ? (
        <TaskScheduled routines={scheduled} />
      ) : tab === "done" ? (
        done.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Nothing done yet"
            description="Finished tasks land here."
          />
        ) : (
          <Card className="overflow-hidden p-0">
            <ul role="list" className="divide-y">
              {done.map((task) => (
                <TaskRow key={task.id} task={task} onOpen={show} onToggle={toggle} />
              ))}
            </ul>
          </Card>
        )
      ) : sections.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="All clear"
          description="Nothing needs you and nothing is running. Hand something over above."
        />
      ) : (
        sections.map((section) => (
          <InboxGroup
            key={section.state}
            section={section}
            onOpen={show}
            onToggle={toggle}
            onChanged={async () => {
              await refresh();
            }}
            suggestions={suggestions}
          />
        ))
      )}

      <TaskEditor
        task={open}
        onClose={() => setOpenId(null)}
        onSaved={async () => {
          setOpenId(null);
          await refresh();
        }}
        onDelete={remove}
      />
    </PageLayout>
  );
}

interface SuggestionActions {
  onStart: (task: Task) => Promise<void>;
  onDismiss: (task: Task, reason?: DismissReason) => Promise<void>;
}

function InboxGroup({
  section,
  onOpen,
  onToggle,
  onChanged,
  suggestions,
}: {
  section: InboxSection;
  onOpen: (id: string) => void;
  onToggle: (task: Task) => Promise<void>;
  onChanged: () => Promise<void>;
  suggestions: SuggestionActions;
}) {
  const headingId = `tasks-${section.state}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1.5">
      <h2
        id={headingId}
        className={cn(
          "px-1 text-xs font-medium",
          statusTextClass(taskStateLabels[section.state].tone),
        )}
      >
        {section.label}
        <span className="text-muted-foreground ml-1.5">{section.rows.length}</span>
      </h2>
      <Card className="overflow-hidden p-0">
        <ul role="list" className="divide-y">
          {section.rows.map((row) => (
            <InboxItem
              key={row.key}
              row={row}
              onOpen={onOpen}
              onToggle={onToggle}
              onChanged={onChanged}
              suggestions={suggestions}
            />
          ))}
        </ul>
      </Card>
    </section>
  );
}

function InboxItem({
  row,
  onOpen,
  onToggle,
  onChanged,
  suggestions,
}: {
  row: InboxRow;
  onOpen: (id: string) => void;
  onToggle: (task: Task) => Promise<void>;
  onChanged: () => Promise<void>;
  suggestions: SuggestionActions;
}) {
  if (row.kind === "task" && row.task.state === "suggested") {
    return <SuggestionRow task={row.task} {...suggestions} />;
  }
  if (row.kind === "task" && row.task.state === "needs_you") {
    return (
      <>
        <TaskRow task={row.task} onOpen={onOpen} onToggle={onToggle} />
        <li className="list-none">
          <TaskWaitsInPlace task={row.task} onChanged={onChanged} />
        </li>
      </>
    );
  }
  if (row.kind === "task") return <TaskRow task={row.task} onOpen={onOpen} onToggle={onToggle} />;
  const link =
    row.kind === "bot"
      ? {
          to: `/chats/${row.bot.id}`,
          icon: MessageSquare,
          title: row.bot.name,
          line: botLine(row.bot),
          where: "Chat",
        }
      : row.kind === "review"
        ? {
            to: reviewPath(row.review.id),
            icon: GitPullRequest,
            title: row.review.title,
            line: reviewLine(row.review),
            where: "Review",
          }
        : {
            to: threadPath(row.thread.id),
            icon: Code2,
            title: row.thread.title,
            line: statusLine(row.thread),
            where: "Code",
          };
  return (
    <li>
      <Link to={link.to} className={ROW}>
        <link.icon className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-6 [overflow-wrap:anywhere]">{link.title}</span>
          <span className="text-muted-foreground block truncate text-xs">{link.line}</span>
        </span>
        <span className="text-muted-foreground mt-1 shrink-0 text-xs">{link.where}</span>
      </Link>
    </li>
  );
}

function SuggestionRow({ task, onStart, onDismiss }: { task: Task } & SuggestionActions) {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return (
    <li className={ROW}>
      <Lightbulb className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-6 [overflow-wrap:anywhere]">{task.title}</span>
        <span className="text-muted-foreground block text-xs [overflow-wrap:anywhere]">
          {taskLine(task)}
          {task.bot ? ` · ${task.bot.name}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          aria-label={`Dismiss "${task.title}"`}
          onClick={() => void run(() => onDismiss(task))}
        >
          Dismiss
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Dismiss "${task.title}" with a reason`}
              />
            }
          >
            <ChevronDown className="size-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {DISMISS_REASONS.map((reason) => (
              <DropdownMenuItem
                key={reason}
                onSelect={() => void run(() => onDismiss(task, reason))}
              >
                {reason}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="sm"
          disabled={busy}
          aria-label={`Start "${task.title}"`}
          onClick={() => void run(() => onStart(task))}
        >
          Start
        </Button>
      </span>
    </li>
  );
}

function TaskRow({
  task,
  onOpen,
  onToggle,
}: {
  task: Task;
  onOpen: (id: string) => void;
  onToggle: (task: Task) => Promise<void>;
}) {
  const isDone = task.status === "done";
  const overdue = !isDone && task.dueAt !== null && new Date(task.dueAt).getTime() < Date.now();
  const line = taskLine(task);
  return (
    <li className={ROW}>
      <button
        type="button"
        onClick={() => void onToggle(task)}
        className="text-muted-foreground hover:text-primary mt-0.5 shrink-0"
        aria-label={isDone ? `Mark "${task.title}" as not done` : `Complete "${task.title}"`}
      >
        {isDone ? <CheckCircle2 className="text-primary size-5" /> : <Circle className="size-5" />}
      </button>
      <button type="button" onClick={() => onOpen(task.id)} className="min-w-0 flex-1 text-left">
        <span
          className={cn(
            "block text-[15px] leading-6 [overflow-wrap:anywhere]",
            isDone && "text-muted-foreground line-through",
          )}
        >
          {task.title}
        </span>
        <span className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {line && <span className="max-w-full truncate">{line}</span>}
          {task.dueAt && (
            <span
              className={cn(
                "inline-flex items-center gap-1",
                overdue && "text-destructive font-medium",
              )}
            >
              <CalendarDays className="size-3" />
              {overdue ? "Overdue · " : ""}
              {formatDue(task.dueAt)}
            </span>
          )}
          {isDone && task.completedAt && <span>Done {formatRelativeTime(task.completedAt)}</span>}
        </span>
      </button>
      <span className="text-muted-foreground mt-1 flex shrink-0 items-center gap-2 text-xs">
        {(task.priority === "high" || task.priority === "urgent") && !isDone && (
          <span
            className={cn(
              "inline-flex items-center gap-1 font-medium capitalize",
              task.priority === "urgent" && "text-destructive",
            )}
          >
            <Flag className="size-3" />
            {task.priority}
          </span>
        )}
        {task.bot?.name}
        {task.state === "review" && task.closeProposed && (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Close "${task.title}"`}
            onClick={() => void onToggle(task)}
          >
            Close
          </Button>
        )}
      </span>
    </li>
  );
}
