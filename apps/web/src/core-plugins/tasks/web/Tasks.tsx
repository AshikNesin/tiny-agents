import { useMemo, useRef, useState, type ReactNode } from "react";
import { useHotkey } from "@groot/ui/hotkeys";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Check, CheckCircle2, ChevronDown, ListTodo } from "lucide-react";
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
import type { Task, TaskHome } from "../contract";
import { homeLists, isIdea, itemHref, itemTitle, taskLine, type AskItem } from "./task-inbox";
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
} from "./inbox-parts";
import { useUiStore } from "../../../client/store/ui";
import { DISMISS_REASONS, type DismissReason } from "../../../shared/checkin";
import { useTaskActions, useTaskHome, useWaitsSettled } from "./queries";
import { PageKeys, useApprovalCommands, type KeyCommand } from "../../../client/components/keys";
import { useBotsStore } from "../../../client/store/bots";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";
import { PaneTabs } from "../../../client/components/PaneTabs";
import { HandOver } from "./HandOver";
import { AskCard } from "./ask-card";
import { useArrival, useInboxCursor, useListKeysAroundFields } from "./inbox-keys";
import { TaskScheduled, useScheduled } from "./TaskScheduled";
import {
  QUIET_SELECT,
  ROW,
  ROW_LIST,
  StateDot,
  TRIAGE_LIST,
  HIGHLIGHT,
  highlightProps,
  INBOX_LIST,
  FROM_HOME,
} from "./task-ui";

type Tab = "inbox" | "activity" | "todos" | "scheduled";

const tabOf = (value: string | null): Tab =>
  value === "activity" || value === "progress" || value === "done"
    ? "activity"
    : value === "todos" || value === "scheduled"
      ? value
      : "inbox";

type Section = "later" | "updates" | "running" | "ideas" | "done";

const SECTION_LABEL: Record<Section, string> = {
  later: "Later",
  updates: "Updates",
  running: "Running",
  ideas: "Ideas from your bots",
  done: "Done",
};

const FOLDED_FIRST: ReadonlySet<Section> = new Set(["later", "ideas", "done"]);

const sectionName = (section: Section) =>
  FOLDED_FIRST.has(section) ? `home:${section}:open` : `home:${section}`;

const ALL_BOTS = "all";

const EMPTY_HOME: TaskHome = { tasks: [], asks: [], needsYou: 0 };

type Row =
  | { spot: string; kind: "ask"; item: AskItem }
  | { spot: string; kind: "later"; item: AskItem }
  | { spot: string; kind: "task"; task: Task };

const plural = (count: number, noun: string) => (count === 1 ? `1 ${noun}` : `${count} ${noun}s`);

function quietLine(running: number, fresh: number): string {
  const parts = [
    running > 0 ? `${running} running` : "",
    fresh > 0 ? plural(fresh, "new update") : "",
  ].filter(Boolean);
  return parts.length > 0
    ? `${parts.join(" · ")}. A card shows here when only you can move something on.`
    : "Every loop is closed. Hand something over above.";
}

function quietCount(count: number | null | undefined): ReactNode {
  return count === null || count === undefined ? (
    <span aria-hidden className="invisible text-xs tabular-nums">
      0
    </span>
  ) : (
    <span className="text-muted-foreground/70 text-xs font-normal tabular-nums">{count}</span>
  );
}

function rowTask(row: Row | undefined): Task | null {
  if (!row) return null;
  if (row.kind === "task") return row.task;
  return row.item.kind === "task" ? row.item.task : null;
}

function nextStep(row: Row): { step: "open" | "done" | "start"; label: string } {
  const task = rowTask(row);
  if (row.kind === "task" && task && isIdea(task)) return { step: "start", label: "Start" };
  if (row.kind === "task" && task?.phase === "reported" && task.closeProposed) {
    return { step: "done", label: "Mark done" };
  }
  if (row.kind === "ask" && row.item.ask.kind === "due") return { step: "done", label: "Done" };
  return { step: "open", label: "Open" };
}

export function Tasks() {
  const [params, setParams] = useSearchParams();
  const only = params.get("bot");
  const navigate = useNavigate();
  const { resource, home } = useTaskHome();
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

  const lists = useMemo(() => homeLists(home ?? EMPTY_HOME, only), [home, only]);
  const fresh = lists.updates.filter((task) => task.unread).length;
  const needsYou = only === null ? (home?.needsYou ?? 0) : lists.queue.length;
  const folded = useUiStore((s) => s.foldedSections);
  const toggleFold = useUiStore((s) => s.toggleSection);
  const isFolded = (section: Section) =>
    FOLDED_FIRST.has(section)
      ? !folded.includes(sectionName(section))
      : folded.includes(sectionName(section));
  const scheduled = useScheduled(only);
  const show = (id: string) => navigate(`/tasks/${id}`, { state: FROM_HOME });

  const toggle = async (task: Task) => {
    if (task.status !== "done") actions.markDone(task);
    else actions.reopen(task);
  };
  const startIdea = async (task: Task) => {
    await actions.start(task);
  };
  const dismiss = async (task: Task, reason?: DismissReason) => {
    await actions.dismiss(task, reason);
  };
  const [laterFor, setLaterFor] = useState<string | null>(null);

  const activity: [Section, Task[]][] = [
    ["updates", lists.updates],
    ["running", lists.running],
    ["ideas", lists.ideas],
    ["done", lists.done],
  ];
  const rows = useMemo<Row[]>(() => {
    if (tab === "inbox") {
      return [
        ...lists.queue.map((item): Row => ({ spot: `ask/${item.key}`, kind: "ask", item })),
        ...(isFolded("later")
          ? []
          : lists.later.map((item): Row => ({ spot: `later/${item.key}`, kind: "later", item }))),
      ];
    }
    if (tab === "activity") {
      return activity.flatMap(([section, tasks]) =>
        isFolded(section)
          ? []
          : tasks.map((task): Row => ({ spot: `${section}/${task.id}`, kind: "task", task })),
      );
    }
    if (tab === "todos") {
      return lists.todos.map((task): Row => ({ spot: `todos/${task.id}`, kind: "task", task }));
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, lists, folded]);
  const { cursor, current, moveTo, step } = useInboxCursor(rows);
  const waiting = useMemo(
    () => ({
      tasks: lists.queue.flatMap((item) =>
        item.kind === "task" && (item.ask.kind === "approve" || item.ask.kind === "answer")
          ? [item.task.id]
          : [],
      ),
      bots: lists.queue.flatMap((item) =>
        item.kind === "outside" && item.outside.kind === "chat" ? [item.outside.bot.id] : [],
      ),
    }),
    [lists],
  );
  const waitsSettled = useWaitsSettled(waiting.tasks, waiting.bots);
  const currentTask = rowTask(current);
  const canLater = current?.kind === "ask";
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const loaded = resource.status !== "loading" && home !== undefined;
  const arrival = useArrival(loaded, lists.queue.length > 0, () => {
    if (tab === "inbox" && !current && rows[0]) moveTo(rows[0].spot);
  });
  const enterList = () => {
    box.current?.blur();
    if (!current && rows[0]) moveTo(rows[0].spot);
    else list.current?.querySelector<HTMLElement>("[data-highlighted]")?.focus();
  };
  const approvalCommands = useApprovalCommands("Task");
  useHotkey("/", () => box.current?.focus());
  const commands = useMemo<KeyCommand[]>(() => {
    const openRow = (row: Row) => {
      const task = rowTask(row);
      if (task) return show(task.id);
      if (row.kind !== "task") {
        const href = itemHref(row.item);
        if (href) navigate(href);
      }
    };
    const doNext = (row: Row) => {
      const task = rowTask(row);
      const { step: next } = row.kind === "later" ? { step: "open" as const } : nextStep(row);
      if (next === "done" && task) void toggle(task);
      else if (next === "start" && task) void startIdea(task);
      else openRow(row);
    };
    const openable =
      current !== undefined && (current.kind === "task" || itemHref(current.item) !== null);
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
        enabled: openable,
        run: () => current && doNext(current),
      },
      {
        id: "show-row",
        group: "Go to",
        keys: "o",
        label: "Open the item",
        enabled: openable,
        run: () => current && openRow(current),
      },
      {
        id: "done-row",
        group: "Task",
        keys: "x",
        label: "Mark the task done",
        enabled: currentTask !== null && currentTask.status !== "done" && !isIdea(currentTask),
        run: () => currentTask && void toggle(currentTask),
      },
      {
        id: "later-row",
        group: "Task",
        keys: "h",
        label: "Later: snooze the ask",
        enabled: canLater,
        run: () => current && setLaterFor(current.spot),
      },
      ...approvalCommands,
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cursor, current, currentTask, canLater, approvalCommands]);
  useListKeysAroundFields(
    commands.find((command) => command.id === "open-row"),
    list,
  );

  const highlighted = (spot: string) => spot === current?.spot;
  const laterMenu = (item: AskItem, spot: string) => (
    <span className={QUIET_ACTIONS}>
      <LaterMenu
        title={itemTitle(item)}
        open={laterFor === spot}
        onOpenChange={(open) => setLaterFor(open ? spot : null)}
        onPick={(until) => actions.snooze({ key: item.key, title: itemTitle(item) }, until)}
      />
    </span>
  );
  const section = (key: Section, titles: string[], body: ReactNode, action?: SectionAction) => (
    <section key={key} aria-label={SECTION_LABEL[key]}>
      <GroupHeader
        label={SECTION_LABEL[key]}
        titles={titles}
        folded={isFolded(key)}
        onToggle={() => toggleFold(sectionName(key))}
        action={action ?? null}
      />
      {!isFolded(key) && body}
    </section>
  );

  const inbox = (
    <>
      {lists.queue.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Nothing needs you"
          description={quietLine(lists.running.length, fresh)}
        />
      ) : (
        <>
          {!waitsSettled && <SkeletonList rows={4} secondaryLine />}
          <ul
            role="list"
            aria-label="Needs you"
            className={cn(TRIAGE_LIST, !waitsSettled && "invisible h-0 overflow-hidden")}
            aria-hidden={!waitsSettled || undefined}
          >
            {lists.queue.map((item) => {
              const spot = `ask/${item.key}`;
              return (
                <AskCard
                  key={item.key}
                  item={item}
                  highlighted={highlighted(spot)}
                  later={laterMenu(item, spot)}
                />
              );
            })}
          </ul>
        </>
      )}
      {lists.later.length > 0 &&
        section(
          "later",
          lists.later.map(itemTitle),
          <ul role="list" className={ROW_LIST}>
            {lists.later.map((item) => (
              <SnoozedRow
                key={item.key}
                item={item}
                highlighted={highlighted(`later/${item.key}`)}
                onWake={() => actions.wake(item.key)}
              />
            ))}
          </ul>,
        )}
    </>
  );

  const taskRows = (key: Section | "todos", tasks: Task[]) => (
    <ul role="list" className={ROW_LIST}>
      {tasks.map((task) => {
        const spot = `${key}/${task.id}`;
        return key === "ideas" ? (
          <IdeaRow
            key={task.id}
            task={task}
            highlighted={highlighted(spot)}
            onStart={startIdea}
            onDismiss={dismiss}
          />
        ) : (
          <TaskRow
            key={task.id}
            task={task}
            at={key === "done" ? task.completedAt : task.updatedAt}
            onToggle={toggle}
            highlighted={highlighted(spot)}
            hint={
              <NextHint
                label={nextStep({ spot, kind: "task", task }).label}
                show={highlighted(spot)}
              />
            }
          />
        );
      })}
    </ul>
  );
  const closeAll = (key: Section, tasks: Task[]): SectionAction | undefined =>
    key === "ideas"
      ? {
          label: "Dismiss all",
          run: () => void Promise.all(tasks.map((task) => actions.dismiss(task))),
        }
      : key === "updates" && tasks.some((task) => task.closeProposed)
        ? {
            label: "Mark finished ones done",
            run: () => actions.markAllDone(tasks.filter((task) => task.closeProposed)),
          }
        : undefined;
  const shownActivity = activity.filter(([, tasks]) => tasks.length > 0);
  const activityView =
    shownActivity.length === 0 ? (
      <EmptyState
        icon={CheckCircle2}
        title="Nothing going on"
        description="Work your bots are doing, what they reported and what is done shows here."
      />
    ) : (
      shownActivity.map(([key, tasks]) =>
        section(
          key,
          tasks.map((task) => task.title),
          taskRows(key, tasks),
          closeAll(key, tasks),
        ),
      )
    );
  const todosView =
    lists.todos.length === 0 ? (
      <EmptyState
        icon={ListTodo}
        title="No to-dos"
        description="Type one in the box above, such as “Call the dentist fri”."
      />
    ) : (
      taskRows("todos", lists.todos)
    );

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
            tabs={[
              {
                key: "inbox",
                label: "Needs you",
                trail: quietCount(home ? needsYou : null),
              },
              {
                key: "activity",
                label: "Activity",
                trail:
                  fresh > 0 ? (
                    <span className="text-primary text-xs font-normal">{fresh} new</span>
                  ) : undefined,
              },
              {
                key: "todos",
                label: "To-dos",
                trail: quietCount(home ? lists.todos.length : null),
              },
              { key: "scheduled", label: "Scheduled", trail: quietCount(scheduled.count) },
            ]}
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

        {tab === "scheduled" ? (
          <TaskScheduled
            routines={scheduled.routines}
            runs={scheduled.runs}
            refresh={scheduled.refresh}
            status={scheduled.status}
            loadError={scheduled.loadError}
          />
        ) : resource.status === "failed" && !home ? (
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
        ) : (
          <div ref={list} {...{ [INBOX_LIST]: true }} className="space-y-5">
            {tab === "inbox" ? inbox : tab === "activity" ? activityView : todosView}
          </div>
        )}
      </div>
    </div>
  );
}

type SectionAction = { label: string; run: () => void };

function IdeaRow({
  task,
  onStart,
  onDismiss,
  highlighted,
}: {
  task: Task;
  highlighted?: boolean;
  onStart: (task: Task) => Promise<void>;
  onDismiss: (task: Task, reason?: DismissReason) => Promise<void>;
}) {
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
      <StateDot state="todo" />
      <Who name={task.bot?.name ?? "A bot"} />
      <span className="min-w-0 flex-[1_1_12rem]">
        <TitleLine title={task.title} line={taskLine(task)} />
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
          title={highlighted ? "Start (Enter)" : undefined}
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
  at,
  onToggle,
  highlighted,
  hint,
}: {
  task: Task;
  at: string | null;
  onToggle: (task: Task) => Promise<void>;
  highlighted?: boolean;
  hint?: ReactNode;
}) {
  const isDone = task.status === "done";
  return (
    <li
      {...highlightProps(highlighted)}
      className={cn("group/row rounded-lg", highlighted && HIGHLIGHT)}
    >
      <div className={ROW}>
        {task.bot && task.phase !== "todo" && !isDone ? (
          <StateDot
            state={task.unread ? "unread" : task.phase}
            label={task.unread ? "New" : undefined}
          />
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
          <TitleLine title={task.title} line={taskLine(task)} struck={isDone} strong={task.unread}>
            {!isDone && <Due task={task} />}
          </TitleLine>
        </Link>
        {hint}
        {!isDone && <Flag task={task} />}
        {task.phase === "reported" && (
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
