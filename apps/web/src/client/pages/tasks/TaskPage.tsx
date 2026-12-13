import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Check, Code2, Menu, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@groot/ui/alert";
import { useConfirm } from "@groot/ui/primitives";
import { Button } from "@groot/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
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
import { chatTimeline } from "../../lib/chat-timeline";
import { taskDraftKey } from "../../lib/composer-browser";
import { useTaskInbox, useTaskMutations, useTaskThread } from "../../queries/tasks";
import { chatBots, useBotsStore } from "../../store/bots";
import { originLine } from "../../lib/task-inbox";
import { TaskCode } from "./TaskCode";
import { PaneBar, PaneTabs } from "../../components/PaneTabs";
import { useTaskOwnerActions } from "./TaskWaits";
import { WatchHook } from "./WatchHook";
import type { OwnerSendOutcome, OwnerSubmission } from "../../store/chats";
import { useUiStore } from "../../store/ui";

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

  const confirm = useConfirm();
  const setMobileOpen = useUiStore((state) => state.setMobileOpen);
  const remove = async () => {
    const confirmed = await confirm({
      title: `Delete "${task.title}"?`,
      description: task.bot
        ? "The task and its thread are deleted. Code it started stays in Code."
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
      <header className="border-border flex min-h-13 shrink-0 flex-wrap items-center gap-1 border-b px-2 py-1.5 sm:px-3">
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 md:hidden"
          onClick={() => setMobileOpen(true)}
          aria-label="Open menu"
        >
          <Menu />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label="Back to Home"
          render={<Link to="/tasks" />}
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1 px-1">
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
          size="icon-sm"
          className="text-destructive"
          aria-label="Delete task"
          onClick={() => void remove()}
        >
          <Trash2 />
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
        <PaneBar>
          <PaneTabs
            label="Parts of this task"
            value={run?.threadId ?? THREAD}
            onChange={setView}
            tabs={[
              { key: THREAD, label: "Thread" },
              ...task.code.map((code) => ({
                key: code.threadId,
                label: code.title,
                lead: <Code2 className="size-3.5 shrink-0" aria-hidden />,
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
  const changed = useCallback(async () => {
    await Promise.all([refresh(), onChanged()]);
  }, [refresh, onChanged]);
  const actions = useTaskOwnerActions(task, changed);
  const timeline = useMemo(
    () => chatTimeline(thread.latest?.messages ?? [], []),
    [thread.latest?.messages],
  );
  const busy = thread.latest?.busy ?? false;
  const botName = task.bot?.name ?? "The bot";

  return (
    <div className="flex h-full min-h-0 flex-col">
      {task.trouble && (
        <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pt-3 sm:px-6">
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
  const openEditBot = useUiStore((s) => s.openEditBot);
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
      onEditBot={() => void openEditBot(bot.id)}
      draftKey={taskDraftKey(task.id)}
      mentions={false}
      placeholder={
        task.status === "done"
          ? `Reply to reopen it with ${bot.name}`
          : task.conversationId
            ? `Reply to ${bot.name}`
            : `Tell ${bot.name} what to do about it`
      }
    />
  );
}
