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
import type { Task } from "../contract";
import { askLabels, taskPhaseLabels } from "../../../shared/task-state";
import { MachineStatusBadge } from "../../../client/components/MachineStatusBadge";
import { errorMessage } from "../../../client/lib/errors";
import { ChatComposer, type ChatComposerHandle } from "../../../client/components/ChatComposer";
import { QueuedMessages } from "../../../client/components/chat-pane/QueuedMessages";
import type { OutboxEntry } from "../../../client/lib/chat-session";
import { ChatScrollerProvider } from "../../../client/components/ChatSessionTranscript";
import { Transcript, type TranscriptPages } from "../../../client/components/Transcript";
import { Message } from "../../../client/components/ui/message";
import { MessageScrollerItem } from "../../../client/components/ui/message-scroller";
import { Spinner } from "../../../client/components/ui/spinner";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { TypingIndicator } from "../../../client/components/ui/transcript-parts";
import { TASK_THREAD } from "../../../client/lib/chat-mode";
import { taskDraftKey } from "../../../client/lib/composer-browser";
import { useTaskActions, useTaskHome } from "./queries";
import { useTaskChat } from "./task-threads";
import type { ChatHandle } from "../../../client/store/use-chat";
import { PageKeys, useApprovalCommands, type KeyCommand } from "../../../client/components/keys";
import { pendingApprovals, useAimApprovals } from "../../../client/lib/approval-keys";
import { useBotsStore } from "../../../client/store/bots";
import { HandoffSummary } from "../../t3code/web/public";
import { SettingsLinkedText } from "../../../client/components/SettingsLinkedText";
import { ArtifactPanel } from "../../artifacts/web/public";
import { useArtifactUrl } from "../../artifacts/web/public";
import { useArtifactPanel } from "../../artifacts/web/public";
import { useViewer, viewerRole } from "../../../client/queries/viewer";
import { useTaskOwnerActions } from "./TaskWaits";
import { WatchHook } from "./WatchHook";
import { BackHeader } from "./BackHeader";
import { useLeaveTask } from "./task-ui";
import { TaskFacts, TaskTitle } from "./TaskFacts";

export function TaskPage() {
  const { id } = useParams();
  const { resource, tasks } = useTaskHome();
  const task = tasks?.find((row) => row.id === id);
  if (task) return <TaskView key={task.id} task={task} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BackHeader>
        <h1 className="truncate text-sm font-medium">Task</h1>
      </BackHeader>
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        {resource.status === "loading" ? (
          <SkeletonList rows={4} secondaryLine className="w-full max-w-3xl self-start" />
        ) : resource.status === "failed" && !tasks ? (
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
  const unread = task.unread;
  useEffect(() => {
    if (unread) void actions.seen(task);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, task.id, actions]);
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
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            <MachineStatusBadge status={task.phase} labels={taskPhaseLabels} />
            {task.ask && <MachineStatusBadge status={task.ask.kind} labels={askLabels} />}
          </span>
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
  const chat = useTaskChat(task.id, task.conversationId, task.origin === "watch");
  const actions = useTaskOwnerActions(task);
  const { messages } = chat;
  const pending = useMemo(() => pendingApprovals(messages), [messages]);
  useAimApprovals(pending);
  const approvalCommands = useApprovalCommands("Task");
  const { held, working: busy, waitingOnYou: parked } = chat;
  const botName = task.bot?.name ?? "The bot";
  const composerRef = useRef<ChatComposerHandle>(null);
  const editQueued = async (item: OutboxEntry) => {
    if (await chat.withdraw(item.requestId)) composerRef.current?.restoreText(item.text);
  };
  const pages: TranscriptPages = {
    hasMore: chat.hasMore,
    loadingOlder: chat.loadingOlder,
    loadOlder: chat.loadOlder,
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
          {chat.health === "loading" && chat.timeline.length === 0 ? (
            <div className="text-muted-foreground absolute inset-0 flex items-center justify-center">
              <Spinner className="size-5" />
            </div>
          ) : (
            <Transcript
              botName={botName}
              timeline={chat.timeline}
              pages={pages}
              actions={actions}
              contentTestId={TASK_THREAD.contentTestId}
              tail={
                busy &&
                chat.typing && (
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
          onWithdraw={(requestId) => void chat.withdraw(requestId)}
          onEdit={(item) => void editQueued(item)}
        />
      )}
      {task.bot && (
        <TaskComposer
          composerRef={composerRef}
          task={task}
          botId={task.bot.id}
          busy={busy}
          chat={chat}
          autoFocus={chat.health === "loading" ? null : !parked}
        />
      )}
    </div>
  );
}

function TaskHandoffs({ task }: { task: Task }) {
  if (task.code.length === 0) return null;
  return (
    <section
      aria-label="Coding work"
      className="border-border mx-auto w-full max-w-184 shrink-0 border-b px-4 py-2"
    >
      <h2 className="text-muted-foreground py-1 text-ui">Coding work</h2>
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

function TaskComposer({
  composerRef,
  task,
  botId,
  busy,
  chat,
  autoFocus,
}: {
  composerRef: React.RefObject<ChatComposerHandle | null>;
  task: Task;
  botId: string;
  busy: boolean;
  chat: Pick<ChatHandle, "send" | "stop">;
  autoFocus: boolean | null;
}) {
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

  return (
    <ChatComposer
      ref={composerRef}
      bot={bot}
      model={models.find((m) => m.id === (bot.modelId ?? defaultModel))}
      canAnswer={canAnswer}
      busy={busy}
      onSend={chat.send}
      onStop={chat.stop}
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
