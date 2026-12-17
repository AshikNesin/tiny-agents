import { useEffect, useMemo, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Check, MoreHorizontal, Trash2, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@groot/ui/alert";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import type { Task } from "../../../shared/api/tasks";
import { taskStateLabels } from "../../../shared/task-state";
import { MachineStatusBadge } from "../../components/MachineStatusBadge";
import { errorMessage } from "../../lib/errors";
import { ChatComposer, type ChatComposerHandle } from "../../components/ChatComposer";
import { QueuedMessages } from "../../components/chat-pane/QueuedMessages";
import { queuedToOutbox, type OutboxEntry } from "../../lib/chat-session";
import { ChatScrollerProvider } from "../../components/ChatSessionTranscript";
import { Transcript } from "../../components/Transcript";
import { Message } from "../../components/ui/message";
import { MessageScrollerItem } from "../../components/ui/message-scroller";
import { Spinner } from "../../components/ui/spinner";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { TypingIndicator } from "../../components/ui/transcript-parts";
import { TASK_THREAD } from "../../lib/chat-mode";
import { waitsOnOwner } from "../../lib/tool-call-view";
import { chatTimeline } from "../../lib/chat-timeline";
import { taskDraftKey } from "../../lib/composer-browser";
import { useTaskActions, useTaskInbox, useTaskThread } from "../../queries/tasks";
import { PageKeys, useApprovalCommands, type KeyCommand } from "../../components/keys";
import { pendingApprovals, useAimApprovals } from "../../lib/approval-keys";
import { useBotsStore } from "../../store/bots";
import { HandoffSummary } from "../../components/HandoffSummary";
import { SettingsLinkedText } from "../../components/SettingsLinkedText";
import { ArtifactPanel } from "../../components/artifacts/ArtifactPanel";
import { useArtifactUrl } from "../../components/artifacts/use-artifact-url";
import { useArtifactPanel } from "../../store/artifacts";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useTaskOwnerActions } from "./TaskWaits";
import { WatchHook } from "./WatchHook";
import { BackHeader } from "./BackHeader";
import { useLeaveTask } from "./task-ui";
import { TaskFacts, TaskTitle } from "./TaskFacts";
import type { OwnerSendOutcome, OwnerSubmission } from "../../store/chats";

export function TaskPage() {
  const { id } = useParams();
  const { resource } = useTaskInbox();
  const task = resource.latest?.find((row) => row.id === id);
  if (task) return <TaskView key={task.id} task={task} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BackHeader>
        <h1 className="truncate text-sm font-medium">Task</h1>
      </BackHeader>
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        {resource.status === "loading" ? (
          <SkeletonList rows={4} secondaryLine className="w-full max-w-3xl self-start" />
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

function TaskView({ task }: { task: Task }) {
  const { leave } = useLeaveTask();
  const done = task.status === "done";

  const actions = useTaskActions();
  const finish = () => {
    actions.markDone(task);
    leave();
  };
  const remove = () => {
    leave();
    actions.remove(task);
  };
  const keys = useMemo<KeyCommand[]>(
    () => [
      {
        id: "mark-done",
        group: "Task",
        keys: "x",
        label: "Mark done",
        enabled: !done,
        run: finish,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [done, task],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageKeys commands={keys} />
      <BackHeader
        actions={
          <>
            {task.origin === "watch" && <WatchHook taskId={task.id} />}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="More task actions"
                    title="More"
                  />
                }
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onSelect={remove}>
                  <Trash2 />
                  Delete task
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {done ? (
              <Button variant="outline" size="sm" onClick={() => actions.reopen(task)}>
                Reopen
              </Button>
            ) : (
              <Button size="sm" title="Mark done (x)" onClick={finish}>
                <Check className="sm:hidden" aria-hidden />
                <span className="max-sm:sr-only">Mark done</span>
              </Button>
            )}
          </>
        }
      >
        <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          <TaskTitle key={task.id} task={task} />
          <MachineStatusBadge status={task.state} labels={taskStateLabels} />
        </div>
      </BackHeader>

      {task.bot ? (
        <TaskThreadWithArtifacts key={task.bot.id} task={task} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <TaskFacts task={task} />
        </div>
      )}
    </div>
  );
}

function TaskThreadWithArtifacts({ task }: { task: Task }) {
  useArtifactUrl();
  const artifactOpen = useArtifactPanel((s) => s.open !== null);
  const owner = viewerRole(useViewer()) === "owner";
  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-h-0 min-w-0 flex-1">
        <TaskThread task={task} />
      </div>
      {artifactOpen && task.bot && <ArtifactPanel botId={task.bot.id} owner={owner} />}
    </div>
  );
}

function TaskThread({ task }: { task: Task }) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const actions = useTaskOwnerActions(task);
  const timeline = useMemo(
    () => chatTimeline(thread.latest?.messages ?? [], []),
    [thread.latest?.messages],
  );
  const parked = waitsOnOwner(thread.latest?.messages ?? []);
  const pending = useMemo(
    () => pendingApprovals(thread.latest?.messages ?? []),
    [thread.latest?.messages],
  );
  useAimApprovals(pending);
  const approvalCommands = useApprovalCommands("Task");
  const busy = (thread.latest?.busy ?? false) && !parked;
  const held = useMemo(() => queuedToOutbox(thread.latest?.queued ?? []), [thread.latest?.queued]);
  const botName = task.bot?.name ?? "The bot";
  const composerRef = useRef<ChatComposerHandle>(null);
  const { withdraw } = useTaskActions();
  const withdrawQueued = async (requestId: string): Promise<boolean> =>
    (await withdraw(task.id, requestId)) !== null;
  const editQueued = async (item: OutboxEntry) => {
    const withdrawn = await withdrawQueued(item.requestId);
    if (withdrawn) composerRef.current?.restoreText(item.text);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageKeys source="thread" commands={approvalCommands} />
      <TaskFacts task={task} />
      <TaskHandoffs task={task} />
      {task.trouble && (
        <div className="mx-auto w-full max-w-184 shrink-0 px-4 pt-3">
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>It went wrong</AlertTitle>
            <AlertDescription>
              <SettingsLinkedText text={task.trouble} />
            </AlertDescription>
          </Alert>
        </div>
      )}
      <ChatScrollerProvider mode={TASK_THREAD}>
        <div className="relative flex min-h-0 flex-1 flex-col">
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
      {held.length > 0 && (
        <QueuedMessages
          held={held}
          waitingOnYou={parked}
          onWithdraw={(requestId) => void withdrawQueued(requestId)}
          onEdit={(item) => void editQueued(item)}
        />
      )}
      {task.bot && (task.conversationId || task.trouble) && (
        <TaskComposer
          composerRef={composerRef}
          task={task}
          botId={task.bot.id}
          busy={busy}
          autoFocus={thread.status === "loading" ? null : !parked}
        />
      )}
    </div>
  );
}

function TaskHandoffs({ task }: { task: Task }) {
  if (task.code.length === 0) return null;
  return (
    <section
      aria-label="Handed to T3 Code"
      className="border-border mx-auto w-full max-w-184 shrink-0 border-b px-4 py-2"
    >
      <h2 className="text-muted-foreground py-1 text-ui">Handed to T3 Code</h2>
      <ul role="list" className="divide-border divide-y">
        {task.code.map((handoff) => (
          <li key={handoff.id} className="py-2">
            <HandoffSummary handoff={handoff} actions />
          </li>
        ))}
      </ul>
    </section>
  );
}

const NO_OLDER_PAGES = { hasMore: false, loadingOlder: false, loadOlder: () => undefined };

function TaskComposer({
  composerRef,
  task,
  botId,
  busy,
  autoFocus,
}: {
  composerRef: React.RefObject<ChatComposerHandle | null>;
  task: Task;
  botId: string;
  busy: boolean;
  autoFocus: boolean | null;
}) {
  const actions = useTaskActions();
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
    const sent = await actions.reply(task.id, {
      text: submission.body,
      ...(submission.attachments.length > 0
        ? { attachments: submission.attachments.map((ref) => ref.uploadId) }
        : {}),
      ...(submission.tools ? { tools: submission.tools } : {}),
      whenBusy: submission.whenBusy,
    });
    return sent ? "sent" : "kept";
  };
  const stop = async () => {
    await actions.stop(task.id);
  };

  return (
    <ChatComposer
      ref={composerRef}
      bot={bot}
      model={models.find((m) => m.id === (bot.modelId ?? defaultModel))}
      canAnswer={canAnswer}
      busy={busy}
      onSend={send}
      onStop={stop}
      draftKey={taskDraftKey(task.id)}
      mentions={false}
      autoFocus={autoFocus}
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
