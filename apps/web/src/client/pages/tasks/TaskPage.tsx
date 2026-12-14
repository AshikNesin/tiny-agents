import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Check, Trash2, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@groot/ui/alert";
import { useConfirm } from "@groot/ui/primitives";
import { Button } from "@groot/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { cn } from "@groot/ui/lib/utils";
import { formatDue } from "./task-dates";
import type { Task } from "../../../shared/api/tasks";
import { CODE_ENGINES, taskStateLabels, type CodeEngine } from "../../../shared/task-state";
import { MachineStatusBadge } from "../../components/MachineStatusBadge";
import { errorMessage } from "../../lib/errors";
import { ChatComposer } from "../../components/ChatComposer";
import { ChatScrollerProvider } from "../../components/ChatSessionTranscript";
import { Transcript } from "../../components/Transcript";
import { Message } from "../../components/ui/message";
import { MessageScrollerItem } from "../../components/ui/message-scroller";
import { Spinner } from "../../components/ui/spinner";
import { TypingIndicator } from "../../components/ui/transcript-parts";
import { TASK_THREAD } from "../../lib/chat-mode";
import { waitsOnOwner } from "../../lib/tool-call-view";
import { chatTimeline } from "../../lib/chat-timeline";
import { taskDraftKey } from "../../lib/composer-browser";
import { useTaskInbox, useTaskMutations, useTaskThread } from "../../queries/tasks";
import { chatBots, useBotsStore } from "../../store/bots";
import { originLine } from "../../lib/task-inbox";
import { SCHEDULED_PATH } from "../../../shared/routines-schedule";
import { TaskCode } from "./TaskCode";
import { ArtifactPanel } from "../../components/artifacts/ArtifactPanel";
import { useArtifactUrl } from "../../components/artifacts/use-artifact-url";
import { useArtifactPanel } from "../../store/artifacts";
import { useViewer, viewerRole } from "../../queries/viewer";
import { PaneBar, PaneTabs } from "../../components/PaneTabs";
import { useTaskOwnerActions } from "./TaskWaits";
import { WatchHook } from "./WatchHook";
import { BackHeader } from "./BackHeader";
import { QUIET_SELECT } from "./task-ui";
import type { OwnerSendOutcome, OwnerSubmission } from "../../store/chats";

const THREAD = "thread";

const ENGINE_LABELS: Record<CodeEngine, string> = {
  auto: "Default (T3 Code)",
  here: "Here",
  t3: "T3 Code",
};

export function TaskPage() {
  const { id } = useParams();
  const { resource } = useTaskInbox();
  const task = resource.latest?.find((row) => row.id === id);
  if (task) return <TaskView key={task.id} task={task} onChanged={resource.refresh} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BackHeader>
        <h1 className="truncate text-sm font-medium">Task</h1>
      </BackHeader>
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        {resource.status === "loading" ? (
          <Spinner />
        ) : resource.status === "failed" && !resource.latest ? (
          <ErrorState
            title="Couldn't load this task"
            description={resource.loadError}
            action={
              <Button variant="outline" onClick={() => void resource.refresh()}>
                Retry
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Check}
            title="This task is gone"
            description="It was deleted, or the link is wrong."
            action={
              <Button variant="outline" render={<Link to="/tasks" />}>
                Back to Home
              </Button>
            }
          />
        )}
      </div>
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

  const confirm = useConfirm();
  const remove = async () => {
    const confirmed = await confirm({
      title: `Delete "${task.title}"?`,
      description: task.bot
        ? "The task and its thread are deleted. Code runs and pull requests it started are kept."
        : "The task is permanently deleted.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;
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
      <BackHeader
        actions={
          <>
            {task.origin === "watch" && <WatchHook taskId={task.id} />}
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-destructive"
              aria-label="Delete task"
              title="Delete task"
              onClick={() => void remove()}
            >
              <Trash2 />
            </Button>
            {done ? (
              <Button variant="outline" size="sm" onClick={() => void setStatus("in_progress")}>
                Reopen
              </Button>
            ) : (
              <Button size="sm" onClick={() => void setStatus("done")}>
                Mark done
              </Button>
            )}
          </>
        }
      >
        <h1 className="truncate text-sm font-medium">{task.title}</h1>
        <MachineStatusBadge status={task.state} labels={taskStateLabels} className="shrink-0" />
      </BackHeader>

      {task.code.length > 0 && (
        <PaneBar className="border-b-0">
          <PaneTabs
            label="Parts of this task"
            value={run?.threadId ?? THREAD}
            onChange={setView}
            tabs={[
              { key: THREAD, label: "Thread" },
              ...task.code.map((code) => ({
                key: code.threadId,
                label: code.title,
                trail: code.attention ? (
                  <span className="text-warning shrink-0 text-xs" title={code.attention}>
                    Needs you
                  </span>
                ) : code.running ? (
                  <span className="text-info shrink-0 text-xs">Running</span>
                ) : undefined,
              })),
            ]}
          />
        </PaneBar>
      )}

      {run ? (
        <div className="min-h-0 flex-1">
          <TaskCode key={run.threadId} threadId={run.threadId} />
        </div>
      ) : (
        <TaskThreadWithArtifacts task={task} onChanged={onChanged} />
      )}
    </div>
  );
}

function TaskThreadWithArtifacts({
  task,
  onChanged,
}: {
  task: Task;
  onChanged: () => Promise<void>;
}) {
  useArtifactUrl();
  const artifactOpen = useArtifactPanel((s) => s.open !== null);
  const owner = viewerRole(useViewer()) === "owner";
  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-h-0 min-w-0 flex-1">
        <TaskThread task={task} onChanged={onChanged} />
      </div>
      {artifactOpen && task.bot && <ArtifactPanel botId={task.bot.id} owner={owner} />}
    </div>
  );
}

const FACT_LABEL = "text-muted-foreground py-1";
const FACT_VALUE = "flex min-w-0 flex-wrap items-center gap-x-2 py-1";

function TaskFacts({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const mutations = useTaskMutations();
  const allBots = useBotsStore((state) => state.bots);
  const others = chatBots(allBots, true).filter((bot) => bot.id !== task.bot?.id);
  const codes = Boolean(allBots.find((bot) => bot.id === task.bot?.id)?.projectId);
  const asksWhereCodeRuns = task.status !== "done" && (codes || task.code.length > 0);
  const brief = task.description.trim();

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

  return (
    <dl className="border-border mx-auto grid w-full max-w-[46rem] shrink-0 grid-cols-[5.5rem_minmax(0,1fr)] items-start border-b px-4 py-2 text-[13px]">
      {task.bot && (
        <>
          <dt className={FACT_LABEL}>Bot</dt>
          <dd className={FACT_VALUE}>
            <Link to={`/chats/${task.bot.id}`} className="hover:underline">
              {task.bot.name}
            </Link>
            {others.length > 0 && (
              <Select value="" onValueChange={(botId: string) => void move(botId)}>
                <SelectTrigger
                  aria-label="Move to another bot"
                  size="sm"
                  className={cn(QUIET_SELECT, "-my-1")}
                >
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
          </dd>
        </>
      )}
      <dt className={FACT_LABEL}>Started</dt>
      <dd className={FACT_VALUE}>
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
          <dd className={FACT_VALUE}>{task.waitingFor}</dd>
        </>
      )}
      {task.bot && asksWhereCodeRuns && (
        <>
          <dt className={FACT_LABEL}>Code runs</dt>
          <dd className={FACT_VALUE}>
            <Select
              value={task.codeEngine}
              onValueChange={(engine: string) => void setEngine(engine as CodeEngine)}
            >
              <SelectTrigger
                aria-label="Where code runs"
                size="sm"
                className={cn(QUIET_SELECT, "text-foreground -my-1 -ml-2")}
              >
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
          </dd>
        </>
      )}
      {brief && brief !== task.title && (
        <>
          <dt className={FACT_LABEL}>Brief</dt>
          <dd className="line-clamp-3 min-w-0 py-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {brief}
          </dd>
        </>
      )}
    </dl>
  );
}

function TaskThread({ task, onChanged }: { task: Task; onChanged: () => Promise<void> }) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const changed = useCallback(async () => {
    await Promise.all([refresh(), onChanged()]);
  }, [refresh, onChanged]);
  const actions = useTaskOwnerActions(task, changed);
  const timeline = useMemo(
    () => chatTimeline(thread.latest?.messages ?? [], []),
    [thread.latest?.messages],
  );
  const parked = waitsOnOwner(thread.latest?.messages ?? []);
  const busy = (thread.latest?.busy ?? false) && !parked;
  const botName = task.bot?.name ?? "The bot";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TaskFacts task={task} onChanged={onChanged} />
      {task.trouble && (
        <div className="mx-auto w-full max-w-[46rem] shrink-0 px-4 pt-3">
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>It went wrong</AlertTitle>
            <AlertDescription>{task.trouble}</AlertDescription>
          </Alert>
        </div>
      )}
      <ChatScrollerProvider mode={TASK_THREAD}>
        <div className="relative min-h-0 flex-1">
          {thread.status === "loading" ? (
            <div className="text-muted-foreground absolute inset-0 flex items-center justify-center">
              <Spinner className="size-5" />
            </div>
          ) : thread.status === "failed" && timeline.length === 0 ? (
            <ErrorState
              title="Couldn't load the thread"
              description={thread.loadError}
              action={
                <Button variant="outline" onClick={() => void refresh()}>
                  Retry
                </Button>
              }
            />
          ) : (
            <Transcript
              botName={botName}
              timeline={timeline}
              pages={NO_OLDER_PAGES}
              actions={actions}
              contentTestId={TASK_THREAD.contentTestId}
              tail={
                busy && (
                  <MessageScrollerItem messageId="typing">
                    <Message>
                      <TypingIndicator label={`${botName} is working`} />
                    </Message>
                  </MessageScrollerItem>
                )
              }
            />
          )}
        </div>
      </ChatScrollerProvider>
      {task.bot && (task.conversationId || task.trouble) && (
        <TaskComposer task={task} botId={task.bot.id} busy={busy} onChanged={changed} />
      )}
    </div>
  );
}

const NO_OLDER_PAGES = { hasMore: false, loadingOlder: false, loadOlder: () => undefined };

function TaskComposer({
  task,
  botId,
  busy,
  onChanged,
}: {
  task: Task;
  botId: string;
  busy: boolean;
  onChanged: () => Promise<void>;
}) {
  const mutations = useTaskMutations();
  const bot = useBotsStore((s) => s.fullBots[botId]);
  const loadBot = useBotsStore((s) => s.loadBot);
  const models = useBotsStore((s) => s.models);
  const defaultModel = useBotsStore((s) => s.defaultModel);
  const canAnswer = useBotsStore((s) => s.canAnswer);
  useEffect(() => {
    void loadBot(botId).catch((error: unknown) =>
      toast.error(errorMessage(error, "Failed to load the bot")),
    );
  }, [botId, loadBot]);
  if (!bot) return null;

  const send = async (submission: OwnerSubmission): Promise<OwnerSendOutcome> => {
    try {
      await mutations.reply.mutateAsync({
        id: task.id,
        text: submission.body,
        ...(submission.attachments.length > 0
          ? { attachments: submission.attachments.map((ref) => ref.uploadId) }
          : {}),
        ...(submission.tools ? { tools: submission.tools } : {}),
        whenBusy: submission.whenBusy,
      });
      await onChanged();
      return "sent";
    } catch (error) {
      toast.error(errorMessage(error, "Failed to send your reply"));
      return "kept";
    }
  };
  const stop = async () => {
    try {
      await mutations.stop.mutateAsync(task.id);
      await onChanged();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to stop the bot"));
    }
  };

  return (
    <ChatComposer
      bot={bot}
      model={models.find((m) => m.id === (bot.modelId ?? defaultModel))}
      canAnswer={canAnswer}
      busy={busy}
      onSend={send}
      onStop={stop}
      draftKey={taskDraftKey(task.id)}
      mentions={false}
      placeholder={
        task.status === "done"
          ? `Reply to reopen it with ${bot.name}`
          : task.conversationId
            ? "Reply to this task"
            : `Tell ${bot.name} what to do about it`
      }
    />
  );
}
