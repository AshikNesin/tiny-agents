import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Pencil, Send, X } from "lucide-react";
import { Button, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { isDialogOpen, isEditable, useHotkey } from "@groot/ui/hotkeys";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "../../components/ui/message-scroller";
import { Spinner } from "../../components/ui/spinner";
import {
  threadPath,
  type HarnessInfo,
  type PermissionMode,
  type ThreadSettings,
} from "../../lib/code/api";
import { foldTurns, lastErrorId, lastTurnText } from "../../lib/code/transcript";
import { useCodeThread, type CodeThread } from "../../lib/code/use-thread";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useCommentStore, useThreadComments } from "../../lib/code/comments";
import { Composer } from "./Composer";
import { PendingComments } from "./PendingComments";
import {
  ContextRing,
  DEFAULT,
  ModelPicker,
  PermissionPicker,
  ReasoningPicker,
  useHarnessModels,
  useArchive,
} from "./controls";
import { StreamingTail, TranscriptRow } from "./Transcript";
import type { TranscriptActions, TranscriptContext } from "./transcript-context";

function Running({ thread, canKill }: { thread: CodeThread; canKill: boolean }) {
  const subagents = thread.children
    .map((child) => thread.rows.find((row) => row.id === child.id) ?? child)
    .filter((child) => child.working);
  if (thread.jobs.length === 0 && subagents.length === 0) return null;
  const stop =
    "text-muted-foreground hover:text-foreground shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
  return (
    <ul className="text-muted-foreground space-y-0.5 px-1 text-xs" data-testid="code-running">
      {thread.jobs.map((job) => (
        <li key={job.id} className="flex min-h-6 items-center gap-2">
          <span
            className="bg-info size-1.5 shrink-0 animate-pulse rounded-full motion-reduce:animate-none"
            aria-hidden
          />
          <span className={cn("min-w-0 flex-1 truncate", monoClass)}>{job.command}</span>
          {canKill && (
            <button
              type="button"
              aria-label="Kill job"
              title="Kill job"
              className={stop}
              onClick={() => void thread.killJob(job.id)}
            >
              Stop
            </button>
          )}
        </li>
      ))}
      {subagents.map((child) => (
        <li key={child.id} className="flex min-h-6 items-center gap-2">
          <span
            className="bg-info size-1.5 shrink-0 animate-pulse rounded-full motion-reduce:animate-none"
            aria-hidden
          />
          <Link to={threadPath(child.id)} className="hover:text-foreground min-w-0 flex-1 truncate">
            {child.title}
          </Link>
          <button
            type="button"
            aria-label="Stop subagent"
            title="Stop subagent"
            className={stop}
            onClick={() => void thread.stopSubagent(child.id)}
          >
            Stop
          </button>
        </li>
      ))}
    </ul>
  );
}

function Queued({
  thread,
  manage,
  onEdit,
}: {
  thread: CodeThread;
  manage: boolean;
  onEdit(text: string): void;
}) {
  if (thread.queued.length === 0) return null;
  return (
    <ul className="flex flex-col items-end gap-1" data-testid="code-queued">
      {thread.queued.map((q) => (
        <li
          key={q.id}
          className="bg-bubble-user/60 flex max-w-[80%] min-w-0 items-center gap-2 rounded-[18px] py-1 pr-1.5 pl-3.5 text-sm"
        >
          <span className="text-muted-foreground shrink-0 text-xs">
            {q.from ? `From ${q.from}` : "Queued"}
          </span>
          <span className="min-w-0 flex-1 truncate">{q.text}</span>
          {manage && (
            <>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Edit queued message"
                title="Edit (takes it back into the composer)"
                onClick={() =>
                  void thread
                    .actOnQueued(q.id, "cancel", "take it back")
                    .then((done) => done && onEdit(q.text))
                }
              >
                <Pencil />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Send now"
                title="Send now (interrupts the turn)"
                onClick={() => void thread.actOnQueued(q.id, "send", "send it now")}
              >
                <Send />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Cancel queued message"
                onClick={() => void thread.actOnQueued(q.id, "cancel", "cancel it")}
              >
                <X />
              </Button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function ThreadView({
  id,
  harness,
  insert,
  onShowChanges,
  composerTop,
}: {
  id: string;
  harness: HarnessInfo;
  insert: { text: string; nonce: number } | null;
  onShowChanges?: () => void;
  composerTop?: ReactNode;
}) {
  const state = useCodeThread(id, harness);
  const { working, items, settings, row, listRow, rows, starts, rewind, recover, respond } = state;
  const caps = harness.capabilities;
  const models = useHarnessModels(harness.id);
  const archive = useArchive();
  const owner = viewerRole(useViewer()) === "owner";
  const comments = useThreadComments(id, owner);
  const commentsSent = useCommentStore((s) => s.sent);
  const lastTurn = useMemo(() => lastTurnText(items), [items]);

  const [editing, setEditing] = useState<string | null>(null);
  const [local, setLocal] = useState<{ text: string; nonce: number } | null>(null);
  const canRewind = caps.threads.rewind && owner && !working;

  const edit = useCallback(
    (startId: string) => {
      const start = starts.find((candidate) => candidate.id === startId);
      if (!start) return;
      setEditing(startId);
      setLocal({ text: start.text, nonce: Date.now() });
    },
    [starts],
  );
  const runAgain = state.retry;
  const retry = useCallback(
    (startId: string) => void runAgain(startId).then((done) => done && setEditing(null)),
    [runAgain],
  );

  const actions: TranscriptActions = useMemo(
    () => ({
      recovery: caps.turns.recovery,
      recover: (action) => void recover(action),
      respond,
      ...(canRewind
        ? {
            rewind: {
              turns: new Set(starts.map((start) => start.id)),
              edit,
              retry,
            },
          }
        : {}),
    }),
    [recover, respond, caps, canRewind, starts, edit, retry],
  );
  const ctx: TranscriptContext = useMemo(
    () => ({ instanceId: harness.id, rows }),
    [harness.id, rows],
  );
  const display = useMemo(() => foldTurns(items), [items]);
  const lastNoticeKey = useMemo(() => lastErrorId(items), [items]);

  const archived = Boolean(row?.archived || listRow?.archived);
  const title = row?.title ?? id;

  const stopAgent = state.stop;
  const stop = useCallback(() => void stopAgent(), [stopAgent]);
  useHotkey(
    "escape",
    () => {
      if (isDialogOpen()) return;
      const active = document.activeElement;
      if (isEditable(active)) return (active as HTMLElement).blur();
      stop();
    },
    { inFields: true, enabled: working && caps.turns.interrupt },
  );
  const reload = state.reload;
  const toggleArchive = useCallback(
    () =>
      void archive({ id, title }, !archived, { leave: !archived }).then(
        (done) => done && archived && void reload(),
      ),
    [archive, id, title, archived, reload],
  );

  const model = models.find((m) => m.id === (settings?.model || row?.model));
  const canReason = model?.supportsReasoning !== false;
  const permission = (settings?.permissionMode ??
    row?.permissionMode ??
    null) as PermissionMode | null;
  const changeSetting = (change: Partial<ThreadSettings>, note?: string) =>
    void state.changeSettings(change, note);

  return (
    <div className="flex h-full min-h-0 flex-col" id="code-thread" data-working={working}>
      <div className="relative min-h-0 flex-1">
        {!state.loaded ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="h-full">
              <MessageScrollerViewport className="mx-auto w-full max-w-[46rem] px-4 pt-7 pb-6">
                <MessageScrollerContent className="gap-4" data-testid="code-transcript">
                  {display.map((item) => (
                    <MessageScrollerItem
                      key={item.id}
                      messageId={item.id}
                      scrollAnchor={item.kind === "user"}
                    >
                      <TranscriptRow
                        item={item}
                        ctx={ctx}
                        actions={actions}
                        isLastNotice={item.id === lastNoticeKey}
                      />
                    </MessageScrollerItem>
                  ))}
                  {working && (
                    <MessageScrollerItem messageId="streaming">
                      <StreamingTail text={state.partialText} thinking={state.partialThinking} />
                    </MessageScrollerItem>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}
      </div>

      <div className="shrink-0 pb-3">
        <div className="mx-auto max-w-[46rem] space-y-2 px-4">
          {state.error && (
            <p className="text-destructive px-1 text-xs" role="status">
              {state.error}, reconnecting…
            </p>
          )}
          {archived ? (
            <p className="text-muted-foreground flex min-h-12 items-center justify-center gap-2 text-sm">
              This thread is archived.
              <Button
                variant="outline"
                size="sm"
                onClick={toggleArchive}
                data-testid="code-archived"
              >
                Unarchive to continue
              </Button>
            </p>
          ) : (
            <>
              {composerTop}
              <Running thread={state} canKill={caps.extras.jobs} />
              <Queued
                thread={state}
                manage={caps.turns.manageQueue}
                onEdit={(text) => setLocal({ text, nonce: Date.now() })}
              />
              {editing && (
                <p
                  className="text-muted-foreground flex items-center gap-2 px-1 text-xs"
                  data-testid="code-editing"
                >
                  <span className="flex-1">
                    Editing an earlier turn. Sending puts the files back as they were before it.
                  </span>
                  <Button size="xs" variant="ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </p>
              )}
              <PendingComments threadId={id} enabled={owner} onShow={onShowChanges} />
              <Composer
                draftKey={id}
                harness={harness}
                cwd={row?.cwd}
                threadId={id}
                working={working}
                insert={local && (!insert || local.nonce > insert.nonce) ? local : insert}
                submitLabel={editing ? "Run again from here" : undefined}
                lastTurn={editing ? null : lastTurn}
                onStop={caps.turns.interrupt ? stop : undefined}
                controls={
                  <>
                    {caps.settings.modelSwitch && models.length > 0 && settings && (
                      <ModelPicker
                        models={models}
                        value={settings.model || row?.model || DEFAULT}
                        onChange={(m) => changeSetting({ model: m === DEFAULT ? null : m })}
                        withDefault
                      />
                    )}
                    {caps.settings.modelSwitch && settings && canReason && (
                      <ReasoningPicker
                        levels={caps.settings.effortLevels}
                        value={settings.effort || DEFAULT}
                        onChange={(v) => changeSetting({ effort: v === DEFAULT ? null : v })}
                      />
                    )}
                    {permission && caps.settings.permissionModes.length > 0 && (
                      <PermissionPicker
                        modes={caps.settings.permissionModes}
                        value={permission}
                        onChange={(mode) =>
                          changeSetting({ permissionMode: mode }, "Permissions changed")
                        }
                      />
                    )}
                    <ContextRing
                      used={state.context.used}
                      max={state.context.max ?? model?.contextWindow}
                    />
                  </>
                }
                onSend={async (message, options) => {
                  if (editing) {
                    await rewind(editing, message);
                    setEditing(null);
                    return;
                  }
                  const withReview = comments.length > 0;
                  await state.send({ message, ...options, withReview });
                  if (withReview) commentsSent(id);
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
