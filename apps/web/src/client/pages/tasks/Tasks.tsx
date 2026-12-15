import { useMemo, useRef, useState } from "react";
import { useHotkey } from "@groot/ui/hotkeys";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowUpRight, Check, CheckCircle2, ChevronDown } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { cn } from "@groot/ui/lib/utils";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { ReactNode } from "react";
import type { Task } from "../../../shared/api/tasks";
import { errorMessage } from "../../lib/errors";
import { botLine, taskLine, type InboxRow, type InboxSection } from "../../lib/task-inbox";
import { DISMISS_REASONS, type DismissReason } from "../../../shared/checkin";
import {
  useMarkDone,
  useReopen,
  useTaskInbox,
  useTaskMutations,
  useWaitsSettled,
} from "../../queries/tasks";
import { PageKeys, useApprovalCommands, type KeyCommand } from "../../components/keys";
import { useBotsStore } from "../../store/bots";
import { NavButton } from "../../components/shell/NavButton";
import { HandoffSummary } from "../../components/HandoffSummary";
import { PaneTabs } from "../../components/PaneTabs";
import { HandOver } from "./HandOver";
import { spotOf, useArrival, useInboxCursor, useListKeysAroundFields } from "./inbox-keys";
import { TaskScheduled, useScheduled } from "./TaskScheduled";
import { BotWaitsInPlace, TaskWaitsInPlace } from "./TaskWaits";
import { formatDue } from "./task-dates";
import {
  QUIET_SELECT,
  ROW,
  ROW_LIST,
  SectionLabel,
  StateDot,
  TRIAGE_LIST,
  TriageCard,
  HIGHLIGHT,
  highlightProps,
  INBOX_LIST,
  FROM_HOME,
} from "./task-ui";

type Tab = "inbox" | "scheduled" | "done";

const tabOf = (value: string | null): Tab =>
  value === "scheduled" || value === "done" ? value : "inbox";

function onlyBot(sections: InboxSection[], botId: string | null): InboxSection[] {
  if (!botId) return sections;
  return sections.flatMap((section) => {
    const rows = section.rows.filter((row) =>
      row.kind === "task"
        ? row.task.bot?.id === botId
        : row.kind === "bot"
          ? row.bot.id === botId
          : row.kind === "handoff"
            ? row.handoff.bot.id === botId
            : false,
    );
    return rows.length > 0 ? [{ ...section, rows }] : [];
  });
}

const ALL_BOTS = "all";

export function Tasks() {
  const [params, setParams] = useSearchParams();
  const only = params.get("bot");
  const navigate = useNavigate();
  const { resource, sections: allSections } = useTaskInbox();
  const { refresh } = resource;
  const mutations = useTaskMutations();
  const bots = useBotsStore((s) => s.bots);
  const tab = tabOf(params.get("tab"));
  const setParam = (key: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  const setTab = (next: Tab) => setParam("tab", next === "inbox" ? null : next);

  const tasks = resource.latest;
  const sections = useMemo(() => onlyBot(allSections, only), [allSections, only]);
  const done = useMemo(
    () =>
      (tasks ?? [])
        .filter((task) => task.state === "done" && (!only || task.bot?.id === only))
        .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")),
    [tasks, only],
  );
  const show = (id: string) => navigate(`/tasks/${id}`, { state: FROM_HOME });
  const scheduled = useScheduled(only);
  const inboxCount = sections.reduce((count, section) => count + section.rows.length, 0);

  const markDone = useMarkDone();
  const reopen = useReopen();
  const toggle = async (task: Task) => {
    if (task.status !== "done") markDone(task);
    else reopen(task);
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

  const rows = useMemo(
    () =>
      tab === "inbox"
        ? sections.flatMap((section) =>
            section.rows.map((row) => ({ ...row, spot: spotOf(section, row) })),
          )
        : [],
    [tab, sections],
  );
  const { cursor, current, moveTo, step } = useInboxCursor(rows);
  const waiting = useMemo(() => {
    const triage = sections.find((section) => section.state === "needs_you")?.rows ?? [];
    return {
      tasks: triage.flatMap((row) =>
        row.kind === "task" && row.task.waits.approvals + row.task.waits.questions > 0
          ? [row.task.id]
          : [],
      ),
      bots: triage.flatMap((row) => (row.kind === "bot" ? [row.bot.id] : [])),
    };
  }, [sections]);
  const waitsSettled = useWaitsSettled(waiting.tasks, waiting.bots);
  const currentTask =
    current?.kind === "task" && current.task.state !== "suggested" ? current.task : null;
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const arrival = useArrival(
    resource.status !== "loading" && tasks !== undefined,
    sections.some((section) => section.state === "needs_you"),
    () => {
      if (tab === "inbox" && !current && rows[0]) moveTo(rows[0].spot);
    },
  );
  const enterList = () => {
    box.current?.blur();
    if (!current && rows[0]) moveTo(rows[0].spot);
    else list.current?.querySelector<HTMLElement>("[data-highlighted]")?.focus();
  };
  const approvalCommands = useApprovalCommands("Task");
  useHotkey("/", () => box.current?.focus());
  const commands = useMemo<KeyCommand[]>(() => {
    const openRow = (row: InboxRow) => {
      if (row.kind === "task") show(row.task.id);
      else if (row.kind === "bot") navigate(`/chats/${row.bot.id}`);
      else if (row.kind === "t3code_sign_in") navigate("/settings/t3code");
    };
    return [
      { id: "next-row", group: "Go to", keys: "j", label: "Next item", run: () => step(1) },
      { id: "prev-row", group: "Go to", keys: "k", label: "Previous item", run: () => step(-1) },
      {
        id: "compose",
        group: "Go to",
        keys: "c",
        label: "Write in the hand-over box (or /)",
        run: () => box.current?.focus(),
      },
      {
        id: "open-row",
        group: "Go to",
        keys: "Enter",
        label: "Open the item",
        enabled: current !== undefined && current.kind !== "handoff",
        run: () => current && openRow(current),
      },
      {
        id: "done-row",
        group: "Task",
        keys: "x",
        label: "Mark the task done",
        enabled: currentTask !== null && currentTask.status !== "done",
        run: () => currentTask && void toggle(currentTask),
      },
      ...approvalCommands,
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cursor, current, currentTask, approvalCommands]);
  useListKeysAroundFields(
    commands.find((command) => command.id === "open-row"),
    list,
  );

  const suggestions = { onStart: startSuggested, onDismiss: dismiss };

  return (
    <div className="flex min-h-full flex-col">
      <PageKeys commands={commands} />
      <header className="flex h-12 shrink-0 items-center px-3 sm:px-4">
        <NavButton />
        <h1 className="ml-1 text-sm font-medium md:sr-only">Home</h1>
      </header>
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-16 sm:px-6 sm:pt-6">
        <HandOver
          bots={bots}
          only={only}
          onChanged={refresh}
          field={box}
          autoFocus={arrival === null ? null : arrival === "box"}
          onArrowDown={rows.length > 0 ? enterList : undefined}
        />

        <div className="mt-7 mb-4 flex items-center gap-2">
          <PaneTabs
            label="Task filters"
            value={tab}
            onChange={setTab}
            tabs={(
              [
                ["inbox", "Inbox", tasks ? inboxCount : undefined],
                ["scheduled", "Scheduled", scheduled.count],
                ["done", "Done", tasks ? done.length : undefined],
              ] as const
            ).map(([key, label, count]) => ({
              key,
              label,
              trail:
                count === undefined ? (
                  <span aria-hidden className="invisible text-xs tabular-nums">
                    0
                  </span>
                ) : (
                  <span className="text-muted-foreground/70 text-xs font-normal tabular-nums">
                    {count}
                  </span>
                ),
            }))}
          />
          {bots.length > 1 && (
            <Select
              value={only ?? ALL_BOTS}
              onValueChange={(value: string) => setParam("bot", value === ALL_BOTS ? null : value)}
            >
              <SelectTrigger aria-label="Show one bot" size="sm" className={QUIET_SELECT}>
                <SelectValue>{bots.find((bot) => bot.id === only)?.name ?? "All bots"}</SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="end" className="max-h-72">
                <SelectItem value={ALL_BOTS}>All bots</SelectItem>
                {bots.map((bot) => (
                  <SelectItem key={bot.id} value={bot.id}>
                    {bot.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {resource.status === "failed" && !tasks ? (
          <ErrorState
            title="Couldn't load tasks"
            description={resource.loadError}
            action={
              <Button variant="outline" onClick={() => void refresh()}>
                Retry
              </Button>
            }
          />
        ) : resource.status === "loading" ? (
          <SkeletonList rows={4} secondaryLine />
        ) : tab === "scheduled" ? (
          <TaskScheduled
            routines={scheduled.routines}
            runs={scheduled.runs}
            refresh={scheduled.refresh}
          />
        ) : tab === "done" ? (
          done.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title="Nothing done yet"
              description="Finished tasks land here."
            />
          ) : (
            <ul role="list" className={ROW_LIST}>
              {done.map((task) => (
                <TaskRow key={task.id} task={task} onToggle={toggle} />
              ))}
            </ul>
          )
        ) : sections.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="All clear"
            description="Nothing needs you and nothing is running. Hand something over above."
          />
        ) : (
          <>
            {!waitsSettled && <SkeletonList rows={4} secondaryLine />}
            <div
              ref={list}
              {...{ [INBOX_LIST]: true }}
              className={cn("space-y-6", !waitsSettled && "invisible h-0 overflow-hidden")}
              aria-hidden={!waitsSettled || undefined}
            >
              {sections.map((section) => {
                const isTriage = section.state === "needs_you";
                return (
                  <section key={section.state} aria-label={section.label}>
                    <SectionLabel
                      label={section.label}
                      count={section.rows.length}
                      accent={isTriage ? "warning" : undefined}
                    />
                    <ul role="list" className={isTriage ? TRIAGE_LIST : ROW_LIST}>
                      {section.rows.map((row) => (
                        <InboxItem
                          key={row.key}
                          row={row}
                          highlighted={spotOf(section, row) === current?.spot}
                          state={section.state}

                          onToggle={toggle}
                          onChanged={refresh}
                          suggestions={suggestions}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

interface SuggestionActions {
  onStart: (task: Task) => Promise<void>;
  onDismiss: (task: Task, reason?: DismissReason) => Promise<void>;
}

interface InboxItemProps {
  row: InboxRow;
  state: InboxSection["state"];
  onToggle: (task: Task) => Promise<void>;
  onChanged: () => Promise<void>;
  suggestions: SuggestionActions;
  highlighted: boolean;
}

function InboxItem({ row, state, highlighted, onToggle, onChanged, suggestions }: InboxItemProps) {
  if (row.kind === "task" && row.task.state === "suggested") {
    return <SuggestionRow task={row.task} highlighted={highlighted} {...suggestions} />;
  }
  if (row.kind === "task" && row.task.state === "needs_you") {
    return (
      <NeedsYouTaskCard task={row.task} highlighted={highlighted}>
        <TaskWaitsInPlace task={row.task} onChanged={onChanged} aimed={highlighted} />
      </NeedsYouTaskCard>
    );
  }
  if (row.kind === "task") {
    return <TaskRow task={row.task} onToggle={onToggle} highlighted={highlighted} />;
  }
  if (row.kind === "handoff") {
    return (
      <TriageCard highlighted={highlighted} className="flex-row items-start gap-2.5 px-3.5 py-3">
        <span className="flex h-5 items-center">
          <StateDot state={state} />
        </span>
        <div className="min-w-0 flex-1">
          <HandoffSummary handoff={row.handoff} by={row.handoff.bot.name} actions compact />
        </div>
        <span className="text-muted-foreground/70 shrink-0 text-[11px] font-medium">T3 Code</span>
      </TriageCard>
    );
  }
  const link =
    row.kind === "bot"
      ? { to: `/chats/${row.bot.id}`, title: row.bot.name, line: botLine(row.bot), where: "Chat" }
      : {
          to: "/settings/t3code",
          title: "Sign in to T3 Code again",
          line: "Its sign-in ran out, so bots cannot hand coding work over.",
          where: "Settings",
        };
  const isTriage = state === "needs_you";
  if (isTriage) {
    return (
      <TriageCard highlighted={highlighted}>
        <Link
          to={link.to}
          className="flex min-h-11 min-w-0 items-center gap-2.5 px-3.5 py-2.5 hover:bg-muted/40"
        >
          <StateDot state={state} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{link.title}</span>
            <span className="text-muted-foreground block truncate text-xs">{link.line}</span>
          </span>
          <span className="text-muted-foreground/70 inline-flex shrink-0 items-center gap-1 text-xs">
            {link.where}
            <ArrowUpRight className="size-3.5" aria-hidden />
          </span>
        </Link>
        {row.kind === "bot" && (
          <BotWaitsInPlace botId={row.bot.id} botName={row.bot.name} aimed={highlighted} />
        )}
      </TriageCard>
    );
  }
  return (
    <li {...highlightProps(highlighted)} className={cn("rounded-lg", highlighted && HIGHLIGHT)}>
      <Link to={link.to} className={ROW}>
        <StateDot state={state} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{link.title}</span>
          <span className="text-muted-foreground block truncate text-xs">{link.line}</span>
        </span>
        <span className="text-muted-foreground/70 shrink-0 text-xs">{link.where}</span>
      </Link>
    </li>
  );
}

function SuggestionRow({
  task,
  onStart,
  onDismiss,
  highlighted,
}: { task: Task; highlighted?: boolean } & SuggestionActions) {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return (
    <li {...highlightProps(highlighted)} className={cn(ROW, "flex-wrap", highlighted && HIGHLIGHT)}>
      <StateDot state="suggested" />
      <span className="min-w-0 flex-[1_1_12rem]">
        <span className="block truncate text-sm">{task.title}</span>
        <span className="text-muted-foreground block truncate text-xs">
          {taskLine(task)}
          {task.bot ? ` · ${task.bot.name}` : ""}
        </span>
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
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
                size="icon-sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Dismiss "${task.title}" with a reason`}
              />
            }
          >
            <ChevronDown aria-hidden />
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
          variant="outline"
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

function NeedsYouTaskCard({
  task,
  highlighted,
  children,
}: {
  task: Task;
  highlighted?: boolean;
  children?: ReactNode;
}) {
  const overdue = task.dueAt !== null && new Date(task.dueAt).getTime() < Date.now();
  const hasInlineHandoff = task.code.some((handoff) => handoff.status === "needs_user");
  const hasWaits = task.waits.approvals + task.waits.questions > 0;
  const line =
    hasInlineHandoff && !hasWaits && !task.trouble ? "T3 Code needs your reply" : taskLine(task);
  const flagged = task.priority === "high" || task.priority === "urgent";
  return (
    <TriageCard highlighted={highlighted}>
      <div className="flex min-w-0 items-start gap-2.5 px-3.5 py-2.5">
        <span className="flex h-5 items-center">
          <StateDot state="needs_you" />
        </span>
        <Link to={`/tasks/${task.id}`} state={FROM_HOME} className="group min-w-0 flex-1 text-left">
          <span className="block text-sm font-medium text-foreground underline-offset-2 group-hover:underline [overflow-wrap:anywhere]">
            {task.title}
          </span>
          {(line || task.dueAt) && (
            <span className="text-muted-foreground flex min-w-0 items-center gap-x-2 text-xs">
              {line && <span className="truncate">{line}</span>}
              {task.dueAt && (
                <span className={cn("shrink-0", overdue && "text-destructive font-medium")}>
                  {overdue ? "Overdue · " : "Due "}
                  {formatDue(task.dueAt)}
                </span>
              )}
            </span>
          )}
        </Link>
        <span className="text-muted-foreground/70 flex shrink-0 items-center gap-1.5 text-xs">
          {flagged && (
            <span
              className={cn(
                "font-medium capitalize",
                task.priority === "urgent" ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {task.priority}
            </span>
          )}
          {task.bot && <span className="max-w-28 truncate max-sm:hidden">{task.bot.name}</span>}
          <Button
            size="icon-xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-label={`Open "${task.title}"`}
            title={`Open "${task.title}"`}
            render={<Link to={`/tasks/${task.id}`} state={FROM_HOME} />}
          >
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Button>
        </span>
      </div>
      {children}
    </TriageCard>
  );
}

function TaskRow({
  task,
  onToggle,
  highlighted,
  children,
}: {
  task: Task;
  onToggle: (task: Task) => Promise<void>;
  highlighted?: boolean;
  children?: ReactNode;
}) {
  const isDone = task.status === "done";
  const overdue = !isDone && task.dueAt !== null && new Date(task.dueAt).getTime() < Date.now();
  const line = taskLine(task);
  const flagged = (task.priority === "high" || task.priority === "urgent") && !isDone;
  return (
    <li {...highlightProps(highlighted)} className={cn("rounded-lg", highlighted && HIGHLIGHT)}>
      <div className={ROW}>
        {task.bot && !isDone ? (
          <StateDot state={task.state} />
        ) : (
          <button
            type="button"
            onClick={() => void onToggle(task)}
            className="group -m-2 shrink-0 p-2"
            aria-label={isDone ? `Mark "${task.title}" as not done` : `Complete "${task.title}"`}
          >
            <span
              className={cn(
                "flex size-4 items-center justify-center rounded-full border-[1.5px]",
                isDone
                  ? "border-muted-foreground bg-muted-foreground text-background"
                  : "border-muted-foreground/70 group-hover:border-foreground",
              )}
            >
              {isDone && <Check className="size-2.5" strokeWidth={3} aria-hidden />}
            </span>
          </button>
        )}
        <Link to={`/tasks/${task.id}`} state={FROM_HOME} className="min-w-0 flex-1 text-left">
          <span
            className={cn(
              "block text-sm [overflow-wrap:anywhere]",
              isDone && "text-muted-foreground line-through",
            )}
          >
            {task.title}
          </span>
          {(line || (isDone ? task.completedAt : task.dueAt)) && (
            <span className="text-muted-foreground flex min-w-0 items-center gap-x-2 text-xs">
              {line && <span className="truncate">{line}</span>}
              {task.dueAt && !isDone && (
                <span className={cn("shrink-0", overdue && "text-destructive font-medium")}>
                  {overdue ? "Overdue · " : "Due "}
                  {formatDue(task.dueAt)}
                </span>
              )}
              {isDone && task.completedAt && (
                <span className="shrink-0">Done {formatRelativeTime(task.completedAt)}</span>
              )}
            </span>
          )}
        </Link>
        {(flagged || task.bot || task.state === "review") && (
          <span className="text-muted-foreground/70 flex shrink-0 items-center gap-2 text-xs">
            {flagged && (
              <span
                className={cn(
                  "font-medium capitalize",
                  task.priority === "urgent" ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {task.priority}
              </span>
            )}
            {task.bot && <span className="max-w-32 truncate max-sm:hidden">{task.bot.name}</span>}
            {task.state === "review" && (
              <Button
                size="sm"
                variant={task.closeProposed ? "outline" : "ghost"}
                aria-label={`Mark "${task.title}" done`}
                title={task.closeProposed ? "The bot says this is finished (x)" : "Mark done (x)"}
                onClick={() => void onToggle(task)}
              >
                <Check aria-hidden />
                Done
              </Button>
            )}
          </span>
        )}
      </div>
      {children}
    </li>
  );
}
