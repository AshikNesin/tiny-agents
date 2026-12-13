import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  ArchiveRestore,
  ArrowLeft,
  ExternalLink,
  GitBranch,
  Pencil,
  Play,
  Send,
  Square,
  SquareArrowOutUpRight,
  SquareTerminal,
  X,
} from "lucide-react";
import { Button, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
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
  type ThreadSummary,
} from "../../lib/code/api";
import { foldTurns, lastErrorId, lastTurnText } from "../../lib/code/transcript";
import { useCodeThread, type CodeThread } from "../../lib/code/use-thread";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useCommentStore, useThreadComments } from "../../lib/code/comments";
import { isDialogOpen, isEditable, useHotkey } from "@groot/ui/hotkeys";
import { Composer } from "./Composer";
import { PageKeys, type KeyCommand } from "../../components/keys";
import { OpenInEditor } from "./OpenInEditor";
import { PendingComments } from "./PendingComments";
import {
  ContextRing,
  DEFAULT,
  ModelPicker,
  PermissionPicker,
  PullChip,
  ReasoningPicker,
  useHarnessModels,
  useArchive,
} from "./controls";
import { StreamingTail, TranscriptRow } from "./Transcript";
import type { TranscriptActions, TranscriptContext } from "./transcript-context";
import { formatCost } from "../../lib/format";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/media-query";
import type { NextStepsPlace } from "./NextSteps";

function Header({
  row,
  projectName,
  branch,
  pr,
  costUsd,
  onResume,
  onOpenEditor,
  actions,
}: {
  row: ThreadSummary | undefined;
  projectName?: string;
  branch?: string | null;
  pr: { number: number; loop: string; url: string } | null;
  costUsd: number;
  onResume?: () => void;
  onOpenEditor?: () => void;
  actions?: ReactNode;
}) {
  const place = projectName ?? row?.cwd?.split("/").findLast(Boolean);
  return (
    <header className="border-border flex h-13 shrink-0 items-center gap-2 border-b px-2 sm:px-3">
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 lg:hidden"
        aria-label="All threads"
        render={<Link to="/code" />}
      >
        <ArrowLeft />
      </Button>
      <h1 className="flex min-w-0 flex-1 items-baseline gap-1.5 text-sm">
        {place && (
          <span className="text-muted-foreground hidden shrink-0 sm:inline" title={row?.cwd ?? ""}>
            {place} /
          </span>
        )}
        <span className="truncate font-medium" data-testid="code-title">
          {row?.title || "Untitled"}
        </span>
      </h1>
      {onResume && (
        <Button variant="outline" size="sm" onClick={onResume}>
          <Play />
          Resume
        </Button>
      )}
      {actions}
      {costUsd > 0 && (
        <span
          className="text-muted-foreground hidden text-xs tabular-nums md:inline"
          title="Cost of this thread"
          data-testid="code-cost"
        >
          {formatCost(costUsd)}
        </span>
      )}
      {branch && (
        <span
          className={cn(
            "text-muted-foreground bg-muted hidden h-5 max-w-48 shrink items-center gap-1 rounded-md px-1.5 text-[11px] md:inline-flex",
            monoClass,
          )}
          title={branch}
          data-testid="code-branch"
        >
          <GitBranch className="size-3 shrink-0" />
          <span className="truncate">{branch}</span>
        </span>
      )}
      {pr && (
        <a
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          aria-label={`Open pull request #${pr.number} on GitHub`}
        >
          <PullChip pr={pr} />
          <ExternalLink className="text-muted-foreground size-3" />
        </a>
      )}
      {onOpenEditor && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hidden md:inline-flex"
          aria-label="Open in editor"
          title="Open in editor (o)"
          onClick={onOpenEditor}
        >
          <SquareArrowOutUpRight />
        </Button>
      )}
    </header>
  );
}

function Running({ thread, canKill }: { thread: CodeThread; canKill: boolean }) {
  const subagents = thread.children
    .map((child) => thread.rows.find((row) => row.id === child.id) ?? child)
    .filter((child) => child.working);
  if (thread.jobs.length === 0 && subagents.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1 text-xs" data-testid="code-running">
      {thread.jobs.map((job) => (
        <span
          key={job.id}
          className="bg-muted flex items-center gap-1.5 rounded-full py-0.5 pr-0.5 pl-2"
        >
          <SquareTerminal className="text-muted-foreground size-3" />
          <span className={cn("max-w-48 truncate", monoClass)}>{job.command}</span>
          {canKill && (
            <button
              type="button"
              aria-label="Kill job"
              title="Kill job"
              className="text-muted-foreground hover:bg-background hover:text-foreground rounded-full p-0.5"
              onClick={() => void thread.killJob(job.id)}
            >
              <X className="size-3" />
            </button>
          )}
        </span>
      ))}
      {subagents.map((child) => (
        <span
          key={child.id}
          className="bg-muted flex items-center gap-1.5 rounded-full py-0.5 pr-0.5 pl-2"
        >
          <Spinner className="size-3" />
          <Link to={threadPath(child.id)} className="max-w-40 truncate hover:underline">
            {child.title}
          </Link>
          <button
            type="button"
            aria-label="Stop subagent"
            title="Stop subagent"
            className="text-muted-foreground hover:bg-background hover:text-foreground rounded-full p-0.5"
            onClick={() => void thread.stopSubagent(child.id)}
          >
            <Square className="size-3" />
          </button>
        </span>
      ))}
    </div>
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
          className="border-border flex max-w-[85%] min-w-0 items-center gap-2 rounded-2xl border border-dashed py-1 pr-1 pl-3 text-sm"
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
  projectName,
  branch,
  pr = null,
  header = true,
  insert,
  onShowChanges,
  commands = false,
  onReplaced,
  nextSteps,
  composerTop,
}: {
  id: string;
  harness: HarnessInfo;
  projectName?: string;
  branch?: string | null;
  pr?: { number: number; loop: string; url: string } | null;
  header?: boolean;
  insert: { text: string; nonce: number } | null;
  onShowChanges?: () => void;
  commands?: boolean;
  onReplaced?: () => void;
  nextSteps?: (place: NextStepsPlace) => ReactNode;
  composerTop?: ReactNode;
}) {
  const state = useCodeThread(id, harness, onReplaced);
  const { working, items, settings, row, listRow, rows, starts, rewind, recover, respond } = state;
  const caps = harness.capabilities;
  const models = useHarnessModels(harness.id);
  const archive = useArchive();
  const owner = viewerRole(useViewer()) === "owner";
  const comments = useThreadComments(id, owner);
  const commentsSent = useCommentStore((s) => s.sent);
  const lastTurn = useMemo(() => lastTurnText(items), [items]);

  const [editing, setEditing] = useState<string | null>(null);
  const wide = useMediaQuery(DESKTOP_QUERY);
  const showSteps = !working && !editing && items.length > 0;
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
  const reload = state.reload;
  const toggleArchive = useCallback(
    () =>
      void archive({ id, title }, !archived, { leave: !archived }).then(
        (done) => done && archived && void reload(),
      ),
    [archive, id, title, archived, reload],
  );
  const canCompact = caps.turns.compact;
  const lastStart = starts.at(-1)?.id;
  const rewinds = useRef({ edit, retry, lastStart });
  useEffect(() => {
    rewinds.current = { edit, retry, lastStart };
  });
  const canRewindLast = canRewind && Boolean(lastStart);
  const compactContext = state.compact;
  const compact = useCallback(() => void compactContext(), [compactContext]);
  const [editorOpen, setEditorOpen] = useState(0);
  const folder = listRow?.cwd ?? row?.cwd ?? null;
  const openEditor = useCallback(() => setEditorOpen(Date.now()), []);
  const threadCommands = useMemo<KeyCommand[]>(
    () => [
      {
        id: "open-editor",
        group: "Thread",
        keys: "o",
        label: "Open in editor (Cursor or Zed)",
        enabled: Boolean(folder),
        run: openEditor,
      },
      {
        id: "stop",
        group: "Thread",
        keys: "Escape",
        label: "Stop the agent",
        enabled: working,
        run: stop,
      },
      {
        id: "archive",
        group: "Thread",
        label: archived ? "Restore this thread" : "Archive this thread",
        run: toggleArchive,
      },
      {
        id: "edit",
        group: "Thread",
        keys: "e",
        label: "Edit the last turn and run it again",
        enabled: canRewindLast,
        run: () => rewinds.current.edit(rewinds.current.lastStart!),
      },
      {
        id: "retry",
        group: "Thread",
        keys: "t",
        label: "Run the last turn again",
        enabled: canRewindLast,
        run: () => rewinds.current.retry(rewinds.current.lastStart!),
      },
      {
        id: "compact",
        group: "Thread",
        label: "Compact the context",
        enabled: canCompact,
        run: compact,
      },
    ],
    [
      folder,
      openEditor,
      working,
      stop,
      archived,
      toggleArchive,
      canRewindLast,
      canCompact,
      compact,
    ],
  );
  useHotkey(
    "escape",
    () => {
      if (isDialogOpen()) return;
      const active = document.activeElement;
      if (isEditable(active)) return (active as HTMLElement).blur();
      if (working) stop();
    },
    { inFields: true, enabled: commands },
  );

  const model = models.find((m) => m.id === (settings?.model || row?.model));
  const canReason = model?.supportsReasoning !== false;
  const permission = (settings?.permissionMode ??
    row?.permissionMode ??
    null) as PermissionMode | null;
  const changeSetting = (change: Partial<ThreadSettings>, note?: string) =>
    void state.changeSettings(change, note);
  const canResume =
    !working && row?.turnInterrupted && caps.turns.recovery.includes("resume")
      ? () => actions.recover("resume")
      : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col" id="code-thread" data-working={working}>
      {commands && <PageKeys source="thread" commands={threadCommands} />}
      {header && (
        <Header
          row={row}
          projectName={projectName}
          branch={branch}
          pr={pr}
          costUsd={state.costUsd}
          onResume={canResume}
          onOpenEditor={folder ? openEditor : undefined}
          actions={showSteps && wide ? nextSteps?.("header") : undefined}
        />
      )}
      {folder && editorOpen > 0 && (
        <OpenInEditor
          key={editorOpen}
          open
          onOpenChange={(open) => !open && setEditorOpen(0)}
          harness={harness}
          path={folder}
        />
      )}

      <div className="relative min-h-0 flex-1">
        {!state.loaded ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="h-full">
              <MessageScrollerViewport className="mx-auto w-full max-w-3xl px-4 pt-5 pb-4">
                <MessageScrollerContent className="gap-5" data-testid="code-transcript">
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

      <div className="pb-2 pt-2">
        <div className="mx-auto max-w-3xl space-y-2 px-3">
          {state.error && (
            <p className="text-destructive px-1 text-xs" role="status">
              {state.error}, reconnecting…
            </p>
          )}
          {archived ? (
            <Button
              variant="outline"
              className="text-muted-foreground h-11 w-full rounded-2xl"
              onClick={toggleArchive}
              data-testid="code-archived"
            >
              <ArchiveRestore />
              Unarchive to continue
            </Button>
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
                  className="text-muted-foreground flex items-center gap-2 px-2 text-xs"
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
              {showSteps && !wide && nextSteps?.("bar")}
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
                        bare
                        models={models}
                        value={settings.model || row?.model || DEFAULT}
                        onChange={(m) => changeSetting({ model: m === DEFAULT ? null : m })}
                        withDefault
                      />
                    )}
                    {caps.settings.modelSwitch && settings && canReason && (
                      <ReasoningPicker
                        bare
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
