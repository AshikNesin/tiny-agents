import { useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { cn } from "@groot/ui/lib/utils";
import type { Task, TaskPriority, TaskUpdateBody } from "../../../shared/api/tasks";
import { errorMessage } from "../../lib/errors";
import { parseDue } from "../../lib/task-quick-add";
import { TASKS_KEY } from "../../lib/tasks-api";
import { originLine } from "../../lib/task-inbox";
import { useTaskMutations } from "../../queries/tasks";
import { useBotsStore } from "../../store/bots";
import { SCHEDULED_PATH } from "../../../shared/routines-schedule";
import { DefaultBotMark, defaultFirst } from "../../components/DefaultBotMark";
import { formatDue } from "./task-dates";
import { QUIET_SELECT } from "./task-ui";

const FACT_LABEL = "text-muted-foreground py-1.5";
const FACT_VALUE = "flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 py-0.5";
const QUIET_FIELD =
  "-mx-2 h-7 rounded-lg px-2 text-[13px] font-normal hover:bg-muted hover:text-foreground";

const PRIORITIES: { value: TaskPriority; label: string }[] = (
  ["low", "medium", "high", "urgent"] as const
).map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) }));

function useSaveTask(task: Task, onChanged: () => Promise<void>) {
  const client = useQueryClient();
  const { update } = useTaskMutations();
  return async (input: TaskUpdateBody) => {
    const before = client.getQueryData<Task[]>(TASKS_KEY);
    client.setQueryData<Task[]>(TASKS_KEY, (tasks) =>
      tasks?.map((row) => (row.id === task.id ? { ...row, ...input } : row)),
    );
    try {
      await update.mutateAsync({ id: task.id, input });
      await onChanged();
    } catch (error) {
      client.setQueryData(TASKS_KEY, before);
      toast.error(errorMessage(error, "Failed to save the task"));
    }
  };
}

export function TaskTitle({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const save = useSaveTask(task, onChanged);
  const [draft, setDraft] = useState<string | null>(null);
  const settled = useRef(false);
  const finish = (keep: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const title = draft?.trim();
    setDraft(null);
    if (keep && title && title !== task.title) void save({ title });
  };
  const edit = () => {
    settled.current = false;
    setDraft(task.title);
  };
  if (draft !== null) {
    return (
      <Input
        autoFocus
        aria-label="Title"
        value={draft}
        maxLength={300}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => finish(true)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish(false);
          }
        }}
        className="-ml-2 h-7 px-2 text-sm font-medium md:text-sm"
      />
    );
  }
  return (
    <h1 className="w-full min-w-0 text-sm font-medium">
      <button
        type="button"
        title="Rename"
        onClick={edit}
        className="hover:bg-muted -mx-1 line-clamp-2 rounded-md px-1 text-left [overflow-wrap:anywhere]"
      >
        {task.title}
      </button>
    </h1>
  );
}

const DUE_PRESETS = ["Today", "Tomorrow", "Next week", "None"] as const;

const presetDue = (preset: (typeof DUE_PRESETS)[number]): string | null =>
  parseDue(preset)?.toISOString() ?? null;

function DueField({ task, save }: { task: Task; save: (input: TaskUpdateBody) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [unread, setUnread] = useState(false);
  const set = (dueAt: string | null) => {
    setEditing(false);
    setText("");
    setUnread(false);
    if (dueAt !== task.dueAt) void save({ dueAt });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setEditing(false);
      return;
    }
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const typed = text.trim().toLowerCase();
    if (typed === "" || typed === "none") return set(null);
    const due = parseDue(text);
    if (due) set(due.toISOString());
    else setUnread(true);
  };
  const overdue =
    task.dueAt !== null && task.status !== "done" && new Date(task.dueAt).getTime() < Date.now();

  if (!editing) {
    return (
      <Button
        variant="ghost"
        size="sm"
        aria-label={task.dueAt ? `Due ${formatDue(task.dueAt)}, change` : "Add a due date"}
        className={cn(
          QUIET_FIELD,
          task.dueAt ? "text-foreground" : "text-muted-foreground",
          overdue && "text-destructive",
        )}
        onClick={() => setEditing(true)}
      >
        {task.dueAt ? `${overdue ? "Overdue · " : ""}${formatDue(task.dueAt)}` : "None"}
      </Button>
    );
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-1">
      <Input
        autoFocus
        aria-label="Due"
        placeholder="fri 5pm, tomorrow, in 3 days"
        value={text}
        aria-invalid={unread || undefined}
        onChange={(event) => {
          setText(event.target.value);
          setUnread(false);
        }}
        onKeyDown={onKeyDown}
        className="h-8 max-w-72 text-[13px] md:text-[13px]"
      />
      {unread && (
        <p role="alert" className="text-destructive text-xs">
          That is not a date I can read. Try "fri 5pm" or "in 3 days".
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        {DUE_PRESETS.map((preset) => (
          <Button
            key={preset}
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2.5 text-xs"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => set(presetDue(preset))}
          >
            {preset}
          </Button>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground h-7 px-2 text-xs"
          onClick={() => setEditing(false)}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

function NotesField({
  task,
  save,
}: {
  task: Task;
  save: (input: TaskUpdateBody) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const value = draft ?? task.description;
  return (
    <textarea
      aria-label="Notes"
      placeholder="Add notes"
      value={value}
      rows={1}
      maxLength={8000}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const keep = !cancelled.current;
        cancelled.current = false;
        if (keep && draft !== null && draft.trim() !== task.description.trim()) {
          void save({ description: draft.trim() });
        }
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancelled.current = true;
        if (event.key === "Escape" || (event.key === "Enter" && (event.metaKey || event.ctrlKey))) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      className="placeholder:text-muted-foreground hover:bg-muted/60 focus-visible:bg-muted/60 -mx-2 field-sizing-content max-h-72 min-h-7 w-full resize-none rounded-lg bg-transparent px-2 py-1 text-base leading-5 sm:text-[13px] outline-none [overflow-wrap:anywhere]"
    />
  );
}

function BotField({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const mutations = useTaskMutations();
  const allBots = useBotsStore((state) => state.bots);
  const others = defaultFirst(allBots.filter((bot) => bot.id !== task.bot?.id));

  const move = async (botId: string) => {
    try {
      const moved = await mutations.move.mutateAsync({ id: task.id, botId });
      await onChanged();
      const name = moved.bot?.name ?? "the bot";
      toast.success(task.bot ? `Moved to ${name}` : `Handed to ${name}`);
    } catch (error) {
      toast.error(
        errorMessage(error, task.bot ? "Failed to move the task" : "Failed to hand it over"),
      );
    }
  };

  return (
    <>
      {task.bot && (
        <Link to={`/chats/${task.bot.id}`} className="hover:underline">
          {task.bot.name}
        </Link>
      )}
      {!task.bot && others.length === 0 && <span className="text-muted-foreground">None</span>}
      {others.length > 0 && (
        <Select value="" onValueChange={(botId: string) => void move(botId)}>
          <SelectTrigger
            aria-label={task.bot ? "Move to another bot" : "Hand to a bot"}
            size="sm"
            className={cn(QUIET_SELECT, task.bot ? "-my-1" : "-mx-2 -my-1")}
          >
            <SelectValue placeholder={task.bot ? "Move to…" : "Hand to a bot…"} />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-72">
            {others.map((bot) => (
              <SelectItem key={bot.id} value={bot.id}>
                {bot.name}
                {bot.isDefault && <DefaultBotMark />}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </>
  );
}

export function TaskFacts({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const save = useSaveTask(task, onChanged);
  return (
    <dl className="border-border mx-auto grid w-full max-w-184 shrink-0 grid-cols-[5.5rem_minmax(0,1fr)] items-start border-b px-4 py-2 text-[13px]">
      <dt className={FACT_LABEL}>Bot</dt>
      <dd className={FACT_VALUE}>
        <BotField task={task} onChanged={onChanged} />
      </dd>
      <dt className={FACT_LABEL}>Due</dt>
      <dd className={FACT_VALUE}>
        <DueField task={task} save={save} />
      </dd>
      <dt className={FACT_LABEL}>Priority</dt>
      <dd className={FACT_VALUE}>
        <Select
          value={task.priority}
          onValueChange={(priority: string) => void save({ priority: priority as TaskPriority })}
        >
          <SelectTrigger
            aria-label="Priority"
            size="sm"
            className={cn(
              QUIET_SELECT,
              "-mx-2 -my-1",
              task.priority === "urgent" && "text-destructive",
              task.priority === "high" && "text-foreground",
            )}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {PRIORITIES.map((priority) => (
              <SelectItem key={priority.value} value={priority.value}>
                {priority.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </dd>
      <dt className={FACT_LABEL}>Started</dt>
      <dd className={cn(FACT_VALUE, "py-1.5")}>
        <span>{formatDue(task.createdAt)}</span>
        {task.origin === "schedule" ? (
          <Link to={SCHEDULED_PATH} className="text-muted-foreground hover:underline">
            {originLine(task)}
          </Link>
        ) : (
          <span className="text-muted-foreground">{originLine(task)}</span>
        )}
      </dd>
      {task.waitingFor && (
        <>
          <dt className={FACT_LABEL}>Waiting on</dt>
          <dd className={cn(FACT_VALUE, "py-1.5")}>{task.waitingFor}</dd>
        </>
      )}
      <dt className={FACT_LABEL}>Notes</dt>
      <dd className={FACT_VALUE}>
        <NotesField key={task.id} task={task} save={save} />
      </dd>
    </dl>
  );
}
