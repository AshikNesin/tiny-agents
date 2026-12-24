import { useMemo, useRef, useState } from "react";
import { useHotkey } from "@groot/ui/hotkeys";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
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
import type { ReactNode } from "react";
import type { Task } from "../contract";
import { asksOwner } from "../../../shared/machines/handoff";
import {
  botLine,
  inboxTabs,
  nextStep,
  rowTitle,
  taskLine,
  type InboxGroup,
  type InboxRow,
  type InboxSection,
} from "./task-inbox";
import { useNow, useSnoozeStore } from "./snoozes";
import {
  Age,
  Due,
  Flag,
  GroupHeader,
  LaterMenu,
  NextHint,
  QUIET_ACTIONS,
  SnoozedRow,
  TitleLine,
  Who,
  formatUntil,
} from "./inbox-parts";
import { toast } from "sonner";
import { useUiStore } from "../../../client/store/ui";
import { DISMISS_REASONS, type DismissReason } from "../../../shared/checkin";
import { useTaskActions, useTaskInbox, useWaitsSettled } from "./queries";
import { PageKeys, useApprovalCommands, type KeyCommand } from "../../../client/components/keys";
import { useBotsStore } from "../../../client/store/bots";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";
import { HandoffSummary } from "../../t3code/web/public";
import { PaneTabs } from "../../../client/components/PaneTabs";
import { HandOver } from "./HandOver";
import { useArrival, useInboxCursor, useListKeysAroundFields } from "./inbox-keys";
import { TaskScheduled, useScheduled } from "./TaskScheduled";
import { BotWaitsInPlace, TaskWaitsInPlace } from "./TaskWaits";
import {
  QUIET_SELECT,
  ROW,
  ROW_LIST,
  StateDot,
  TRIAGE_LIST,
  TriageCard,
  HIGHLIGHT,
  highlightProps,
  INBOX_LIST,
  FROM_HOME,
} from "./task-ui";

type Tab = "inbox" | "progress" | "scheduled" | "done";

const tabOf = (value: string | null): Tab =>
  value === "progress" || value === "scheduled" || value === "done" ? value : "inbox";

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

const foldName = (group: InboxGroup) => `home:${group.key}`;
const spotOf = (group: InboxGroup, row: InboxRow) => `${group.key}/${row.key}`;
const countRows = (groups: readonly InboxGroup[]) =>
  groups.reduce((count, group) => count + group.rows.length, 0);

export function Tasks() {
  const [params, setParams] = useSearchParams();
  const only = params.get("bot");
  const navigate = useNavigate();
  const { resource, sections: allSections } = useTaskInbox();
  const { refresh } = resource;
  const actions = useTaskActions();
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
  const now = useNow();
  const snoozes = useSnoozeStore((s) => s.snoozes);
  const snooze = useSnoozeStore((s) => s.snooze);
  const wake = useSnoozeStore((s) => s.wake);
  const folded = useUiStore((s) => s.foldedSections);
  const toggleFold = useUiStore((s) => s.toggleSection);
  const tabs = useMemo(
    () => inboxTabs(onlyBot(allSections, only), snoozes, now),
    [allSections, only, snoozes, now],
  );
  const groups = tab === "inbox" ? tabs.needs_you : tab === "progress" ? tabs.in_progress : NONE;
  const done = useMemo(
    () =>
      (tasks ?? [])
        .filter((task) => task.state === "done" && (!only || task.bot?.id === only))
        .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")),
    [tasks, only],
  );
  const show = (id: string) => navigate(`/tasks/${id}`, { state: FROM_HOME });
  const scheduled = useScheduled(only);

  const toggle = async (task: Task) => {
    if (task.status !== "done") actions.markDone(task);
    else actions.reopen(task);
  };

  const startSuggested = async (task: Task) => {
    await actions.start(task);
  };

  const dismiss = async (task: Task, reason?: DismissReason) => {
    await actions.dismiss(task, reason);
  };

  const later = (row: InboxRow, until: Date) => {
    snooze(row.key, until.getTime());
    toast(`Snoozed until ${formatUntil(until.getTime())}`, {
      description: rowTitle(row),
      action: { label: "Undo", onClick: () => wake(row.key) },
    });
  };
  const [laterFor, setLaterFor] = useState<string | null>(null);

  const rows = useMemo(
    () =>
      groups.flatMap((group) =>
        folded.includes(foldName(group))
          ? []
          : group.rows.map((row) => ({ ...row, group: group.key, spot: spotOf(group, row) })),
      ),
    [groups, folded],
  );
  const { cursor, current, moveTo, step } = useInboxCursor(rows);
  const waiting = useMemo(() => {
    const triage = tabs.needs_you.find((group) => group.key === "needs_you")?.rows ?? [];
    return {
      tasks: triage.flatMap((row) =>
        row.kind === "task" && row.task.waits.approvals + row.task.waits.questions > 0
          ? [row.task.id]
          : [],
      ),
      bots: triage.flatMap((row) => (row.kind === "bot" ? [row.bot.id] : [])),
    };
  }, [tabs]);
  const waitsSettled = useWaitsSettled(waiting.tasks, waiting.bots);
  const currentTask =
    current?.kind === "task" && current.task.state !== "suggested" ? current.task : null;
  const canSnooze = tab === "inbox" && current !== undefined;
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const arrival = useArrival(
    resource.status !== "loading" && tasks !== undefined,
    tabs.needs_you.some((group) => group.key === "needs_you"),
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
      else if (row.kind === "t3code_sign_in") navigate("/settings/mcp");
    };
    const doNext = (row: InboxRow & { group: InboxGroup["key"] }) => {
      const { step: next } = row.group === "snoozed" ? { step: "open" as const } : nextStep(row);
      if (next === "done" && row.kind === "task") void toggle(row.task);
      else if (next === "start" && row.kind === "task") void startSuggested(row.task);
      else openRow(row);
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
        label: "Do the item's next step: open, start or mark done",
        enabled: current !== undefined && current.kind !== "handoff",
        run: () => current && doNext(current),
      },
      {
        id: "show-row",
        group: "Go to",
        keys: "o",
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
      {
        id: "later-row",
        group: "Task",
        keys: "h",
        label: "Snooze the item for later",
        enabled: canSnooze,
        run: () => current && setLaterFor(current.spot),
      },
      ...approvalCommands,
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cursor, current, currentTask, canSnooze, approvalCommands]);
  useListKeysAroundFields(
    commands.find((command) => command.id === "open-row"),
    list,
  );

  const suggestions = { onStart: startSuggested, onDismiss: dismiss };
  const tasksIn = (group: InboxGroup) =>
    group.rows.flatMap((row) => (row.kind === "task" ? [row.task] : []));
  const closeAll = (group: InboxGroup) =>
    group.key === "review"
      ? { label: "Mark all done", run: () => actions.markAllDone(tasksIn(group)) }
      : group.key === "suggested"
        ? {
            label: "Dismiss all",
            run: () => void Promise.all(tasksIn(group).map((task) => actions.dismiss(task))),
          }
        : null;
  const inProgress = countRows(tabs.in_progress);

  return (
    <div className="flex min-h-full flex-col">
      <PageKeys commands={commands} />
      <PageHeader title="Home" phoneOnly />
      <div className="mx-auto w-full max-w-4xl flex-1 px-4 pb-16 sm:px-6 sm:pt-6">
        <HandOver
          bots={bots}
          only={only}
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
                ["inbox", "Needs you", tasks ? countRows(tabs.needs_you) : undefined],
                ["progress", "In progress", tasks ? inProgress : undefined],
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
            status={scheduled.status}
            loadError={scheduled.loadError}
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
                <TaskRow key={task.id} task={task} at={task.completedAt} onToggle={toggle} />
              ))}
            </ul>
          )
        ) : groups.length === 0 ? (
          tab === "inbox" ? (
            <EmptyState
              icon={CheckCircle2}
              title="Nothing needs you"
              description={
                inProgress > 0
                  ? `${inProgress} in progress. You will see it here when a bot needs you.`
                  : "Every loop is closed. Hand something over above."
              }
            />
          ) : (
            <EmptyState
              icon={CheckCircle2}
              title="Nothing in progress"
              description="Work a bot is doing, waiting on or that you snoozed shows here."
            />
          )
        ) : (
          <>
            {!waitsSettled && <SkeletonList rows={4} secondaryLine />}
            <div
              ref={list}
              {...{ [INBOX_LIST]: true }}
              className={cn("space-y-5", !waitsSettled && "invisible h-0 overflow-hidden")}
              aria-hidden={!waitsSettled || undefined}
            >
              {groups.map((group) => {
                const isTriage = group.key === "needs_you";
                const isFolded = folded.includes(foldName(group));
                return (
                  <section key={group.key} aria-label={group.label}>
                    <GroupHeader
                      group={group}
                      folded={isFolded}
                      onToggle={() => toggleFold(foldName(group))}
                      closeAll={closeAll(group)}
                    />
                    {!isFolded && (
                      <ul role="list" className={isTriage ? TRIAGE_LIST : ROW_LIST}>
                        {group.rows.map((row) => {
                          const spot = spotOf(group, row);
                          const highlighted = spot === current?.spot;
                          const snoozer =
                            tab === "inbox" ? (
                              <span className={QUIET_ACTIONS}>
                                <LaterMenu
                                  title={rowTitle(row)}
                                  open={laterFor === spot}
                                  onOpenChange={(open) => setLaterFor(open ? spot : null)}
                                  onPick={(until) => later(row, until)}
                                />
                              </span>
                            ) : null;
                          return group.key === "snoozed" ? (
                            <SnoozedRow
                              key={row.key}
                              row={row}
                              until={snoozes[row.key] ?? 0}
                              highlighted={highlighted}
                              onWake={() => wake(row.key)}
                            />
                          ) : (
                            <InboxItem
                              key={row.key}
                              row={row}
                              highlighted={highlighted}
                              state={group.key}
                              later={snoozer}
                              onToggle={toggle}
                              suggestions={suggestions}
                            />
                          );
                        })}
                      </ul>
                    )}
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

const NONE: InboxGroup[] = [];

interface SuggestionActions {
  onStart: (task: Task) => Promise<void>;
  onDismiss: (task: Task, reason?: DismissReason) => Promise<void>;
}

interface InboxItemProps {
  row: InboxRow;
  state: InboxSection["state"];
  onToggle: (task: Task) => Promise<void>;
  suggestions: SuggestionActions;
  highlighted: boolean;
  later: ReactNode;
}

function InboxItem({ row, state, highlighted, later, onToggle, suggestions }: InboxItemProps) {
  if (row.kind === "task" && row.task.state === "suggested") {
    return (
      <SuggestionRow task={row.task} highlighted={highlighted} later={later} {...suggestions} />
    );
  }
  if (row.kind === "task" && row.task.state === "needs_you") {
    return (
      <NeedsYouTaskCard task={row.task} highlighted={highlighted} later={later}>
        <TaskWaitsInPlace task={row.task} aimed={highlighted} />
      </NeedsYouTaskCard>
    );
  }
  if (row.kind === "task") {
    return (
      <TaskRow
        task={row.task}
        at={row.at}
        onToggle={onToggle}
        highlighted={highlighted}
        later={later}
        hint={<NextHint row={row} show={highlighted} />}
      />
    );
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
        <span className="text-muted-foreground/70 shrink-0 text-2xs font-medium">T3 Code</span>
        {later}
      </TriageCard>
    );
  }
  const link =
    row.kind === "bot"
      ? { to: `/chats/${row.bot.id}`, title: row.bot.name, line: botLine(row.bot), where: "Chat" }
      : {
          to: "/settings/mcp",
          title: "Sign in to T3 Code again",
          line: "Its sign-in ran out, so bots cannot hand coding work over.",
          where: "Settings",
        };
  const isTriage = state === "needs_you";
  const body = (
    <>
      <StateDot state={state} />
      <Who name={link.where} />
      <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2.5">
        <span className={cn("truncate text-sm", isTriage && "font-medium")}>{link.title}</span>
        <span className="text-muted-foreground truncate text-xs sm:text-sm">{link.line}</span>
      </span>
    </>
  );
  if (isTriage) {
    return (
      <TriageCard highlighted={highlighted}>
        <div className="group/row flex min-w-0 items-center pr-2">
          <Link
            to={link.to}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 hover:bg-muted/40"
          >
            {body}
            <span className="text-muted-foreground/70 inline-flex shrink-0 items-center gap-1 text-xs sm:hidden">
              {link.where}
            </span>
            <Age at={row.at} />
          </Link>
          {later}
          <ArrowUpRight className="text-muted-foreground/70 mx-2 size-3.5 shrink-0" aria-hidden />
        </div>
        {row.kind === "bot" && (
          <BotWaitsInPlace botId={row.bot.id} botName={row.bot.name} aimed={highlighted} />
        )}
      </TriageCard>
    );
  }
  return (
    <li
      {...highlightProps(highlighted)}
      className={cn("group/row rounded-lg", highlighted && HIGHLIGHT)}
    >
      <Link to={link.to} className={ROW}>
        {body}
        <span className="text-muted-foreground/70 shrink-0 text-xs sm:hidden">{link.where}</span>
        <Age at={row.at} />
      </Link>
    </li>
  );
}

function SuggestionRow({
  task,
  onStart,
  onDismiss,
  highlighted,
  later,
}: { task: Task; highlighted?: boolean; later?: ReactNode } & SuggestionActions) {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return (
    <li
      {...highlightProps(highlighted)}
      className={cn(ROW, "group/row flex-wrap", highlighted && HIGHLIGHT)}
    >
      <StateDot state="suggested" />
      <Who name={task.bot?.name ?? "A bot"} />
      <span className="min-w-0 flex-[1_1_12rem]">
        <TitleLine title={task.title} line={taskLine(task)} />
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {later}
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
          title={highlighted ? "Start (Enter)" : undefined}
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
  later,
  children,
}: {
  task: Task;
  highlighted?: boolean;
  later?: ReactNode;
  children?: ReactNode;
}) {
  const hasInlineHandoff = task.code.some(asksOwner);
  const hasWaits = task.waits.approvals + task.waits.questions > 0;
  const line =
    hasInlineHandoff && !hasWaits && !task.trouble ? "T3 Code needs your reply" : taskLine(task);
  return (
    <TriageCard highlighted={highlighted}>
      <div className="group/row flex min-w-0 items-center gap-3 px-3.5 py-2">
        <StateDot state="needs_you" />
        <Who name={task.bot?.name ?? "You"} />
        <Link to={`/tasks/${task.id}`} state={FROM_HOME} className="group min-w-0 flex-1 text-left">
          <TitleLine title={task.title} line={line} strong>
            <Due task={task} />
          </TitleLine>
        </Link>
        <Flag task={task} />
        <Age at={task.updatedAt} />
        <span className="flex shrink-0 items-center">
          {later}
          <Button
            size="icon-sm"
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
  at,
  onToggle,
  highlighted,
  later,
  hint,
}: {
  task: Task;
  at: string | null;
  onToggle: (task: Task) => Promise<void>;
  highlighted?: boolean;
  later?: ReactNode;
  hint?: ReactNode;
}) {
  const isDone = task.status === "done";
  return (
    <li
      {...highlightProps(highlighted)}
      className={cn("group/row rounded-lg", highlighted && HIGHLIGHT)}
    >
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
        <Who name={task.bot?.name ?? "You"} />
        <Link to={`/tasks/${task.id}`} state={FROM_HOME} className="min-w-0 flex-1 text-left">
          <TitleLine title={task.title} line={taskLine(task)} struck={isDone}>
            {!isDone && <Due task={task} />}
          </TitleLine>
        </Link>
        {hint}
        {!isDone && <Flag task={task} />}
        {later}
        {task.state === "review" && (
          <span
            className={task.closeProposed ? "flex shrink-0" : cn(QUIET_ACTIONS, "max-sm:hidden")}
          >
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
          </span>
        )}
        <Age at={at} />
      </div>
    </li>
  );
}
