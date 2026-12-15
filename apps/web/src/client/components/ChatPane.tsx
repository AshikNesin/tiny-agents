import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { isDialogOpen, isEditable, useHotkey } from "@groot/ui/hotkeys";
import { cn } from "@groot/ui/lib/utils";
import { toast } from "sonner";
import type { Bot } from "../../shared/api/bots";
import type { CatalogModel } from "../../shared/api/models";
import { botsApi } from "../lib/bots-api";
import { useBotsStore } from "../store/bots";
import { fallbackModelId } from "../lib/bot-draft";
import type { OwnerSubmission } from "../store/chats";
import { useChat } from "../store/use-chat";
import { useUiStore } from "../store/ui";
import { useViewer, viewerRole } from "../queries/viewer";
import { BrowserPanel } from "./BrowserPanel";
import { ComputerPanel } from "./ComputerPanel";
import { ArtifactPanel } from "./artifacts/ArtifactPanel";
import { useArtifactUrl } from "./artifacts/use-artifact-url";
import { useArtifactFollow } from "./artifacts/use-artifact-follow";
import { useArtifactPanel } from "../store/artifacts";
import { ChatComposer, type ChatComposerHandle } from "./ChatComposer";
import { ChatScrollerProvider, ChatSessionTranscript } from "./ChatSessionTranscript";
import { LIVE_CHAT } from "../lib/chat-mode";
import { isEcho, type OutboxEntry } from "../lib/chat-session";
import { waitsOnOwner } from "../lib/tool-call-view";
import { pendingApprovals, useAimApprovals } from "../lib/approval-keys";
import { useMessageScroller } from "./ui/message-scroller";
import { errorMessage } from "../lib/errors";
import { ApiError } from "@groot/shell/lib/api";
import { ChatPaneHeader } from "./chat-pane/ChatPaneHeader";
import { ModelWarning } from "./chat-pane/ChatPaneNotices";
import { DropOverlay, useFileDrop } from "./chat-pane/file-drop";
import { useLiveViews } from "./chat-pane/live-views";
import { QueuedMessages } from "./chat-pane/QueuedMessages";
import { PageKeys, useApprovalCommands, useKeyCommands, type KeyCommand } from "./keys";
import { groupBots } from "../lib/bot-groups";
import { lastTurn, type LastTurn } from "../lib/chat-history";
import { LastTurnContext } from "./chat-message/last-turn";
import { LiveBrowserContext } from "./chat-message/LiveBrowserCard";
import { browserUsedThisTurn, latestBrowserTurnKey } from "../lib/browser-panel";
import { EditingBanner } from "./chat-pane/ChatPaneNotices";

interface ChatPaneProps {
  bot: Bot;
  models: CatalogModel[];
  canAnswer: boolean;
  onEditBot: () => void;
  headerActions?: ReactNode;
}

export function ChatPane(props: ChatPaneProps) {
  return (
    <ChatScrollerProvider mode={LIVE_CHAT}>
      <ChatPaneBody {...props} />
    </ChatScrollerProvider>
  );
}

const STOP_SETTLE_MS = 250;
const STOP_SETTLE_TRIES = 20;

async function resetWhenStopReplyLands(botId: string): Promise<Bot> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await botsApi.resetContext({ params: { id: botId } });
    } catch (error) {
      const busy = error instanceof ApiError && error.status === 409;
      if (!busy || attempt >= STOP_SETTLE_TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, STOP_SETTLE_MS));
    }
  }
}

function ChatPaneBody({ bot, models, canAnswer, onEditBot, headerActions }: ChatPaneProps) {
  const providers = useBotsStore((s) => s.providers);
  const adoptBot = useBotsStore((s) => s.adoptBot);
  const chat = useChat(bot.id);
  const { messages, busy } = chat;
  const role = viewerRole(useViewer());
  const owner = role === "owner";
  const composerRef = useRef<ChatComposerHandle>(null);
  const scroller = useMessageScroller();
  const navigate = useNavigate();

  const held = chat.outbox.filter((entry) => !isEcho(entry));
  const blank =
    LIVE_CHAT.emptyState &&
    chat.health !== "loading" &&
    chat.timeline.length === 0 &&
    held.length === 0 &&
    !chat.typing;
  const live = useLiveViews(bot, messages);
  const [dismissedBrowserTurn, setDismissedBrowserTurn] = useState<string | null>(null);
  const browserTurnKey = latestBrowserTurnKey(messages);
  const showFloatingBrowser =
    owner &&
    !live.showBrowser &&
    browserUsedThisTurn(messages, busy) &&
    browserTurnKey !== null &&
    browserTurnKey !== dismissedBrowserTurn;
  const liveBrowser = useMemo(
    () =>
      showFloatingBrowser && browserTurnKey
        ? { botId: bot.id, onDismiss: () => setDismissedBrowserTurn(browserTurnKey) }
        : null,
    [showFloatingBrowser, browserTurnKey, bot.id],
  );
  useArtifactFollow(messages, chat.health !== "loading");
  useArtifactUrl();
  const artifactOpen = useArtifactPanel((s) => s.open !== null);

  const [editing, setEditing] = useState<LastTurn | null>(null);
  const [resetting, setResetting] = useState(false);
  const lastMessage = messages.at(-1);
  const canReset =
    messages.length > 0 && !(lastMessage?.role === "marker" && lastMessage.marker === "reset");
  const resetContext = async () => {
    if (!canReset) {
      toast("Context is already fresh.");
      return;
    }
    if (resetting) return;
    setResetting(true);
    try {
      const kept: string[] = [];
      let droppedFiles = false;
      for (const item of held) {
        if (!(await chat.withdraw(item.requestId))) continue;
        if (item.text.trim()) kept.push(item.text);
        if (item.attachments?.length) droppedFiles = true;
      }
      if (busy) await chat.stop();
      adoptBot(await resetWhenStopReplyLands(bot.id));
      setEditing(null);
      scroller.scrollToEnd({ behavior: "auto" });
      if (kept.length > 0) composerRef.current?.restoreText(kept.join("\n\n"));
      const note = [
        kept.length > 0 &&
          `Your unsent ${kept.length === 1 ? "message is" : "messages are"} back in the box.`,
        droppedFiles && "Attach the files again to send them.",
      ]
        .filter(Boolean)
        .join(" ");
      toast("Context reset", {
        description: note || "The bot no longer sees the messages above the line.",
        action: { label: "Undo", onClick: () => void undoReset() },
      });
    } catch (error) {
      toast.error(errorMessage(error, "Could not reset context"));
    } finally {
      setResetting(false);
    }
  };
  const latestMessages = useRef(messages);
  useEffect(() => {
    latestMessages.current = messages;
  }, [messages]);
  const undoReset = async () => {
    const marker = latestMessages.current.at(-1);
    if (marker?.role !== "marker" || marker.marker !== "reset") {
      toast("Too late to undo: the chat has moved on since the reset.");
      return;
    }
    try {
      adoptBot(await botsApi.rewind({ params: { id: bot.id }, body: { at: marker.id } }));
      toast("The bot sees the earlier messages again.");
    } catch (error) {
      toast.error(errorMessage(error, "Could not undo the reset"));
    }
  };
  const turn = owner && !busy ? lastTurn(messages) : null;
  const openNewestPastChat = async () => {
    try {
      const { chats } = await botsApi.pastChats({ params: { id: bot.id } });
      if (chats[0]) navigate(`/chats/${bot.id}/history/${chats[0].id}`);
    } catch (error) {
      toast.error(errorMessage(error, "Could not open past chats"));
    }
  };
  const rewindTo = async (at: string) => {
    adoptBot(await botsApi.rewind({ params: { id: bot.id }, body: { at } }));
    toast("Earlier version saved to past chats", {
      action: { label: "Open", onClick: () => void openNewestPastChat() },
    });
  };

  const send = async (submission: OwnerSubmission) => {
    scroller.scrollToEnd({ behavior: "auto" });
    if (editing) {
      try {
        await rewindTo(editing.at);
      } catch (error) {
        toast.error(errorMessage(error, "Could not go back to that message"));
        return "kept" as const;
      }
      setEditing(null);
    }
    return chat.send(submission);
  };

  const retryLast = () => {
    if (!turn) return;
    void rewindTo(turn.at)
      .then(() => chat.send({ body: turn.text, attachments: [], mentions: [], whenBusy: "steer" }))
      .catch((error: unknown) => toast.error(errorMessage(error, "Could not run it again")));
  };
  const editLast = () => {
    if (!turn) return;
    setEditing(turn);
    composerRef.current?.setText(turn.text);
  };
  const cancelEdit = () => {
    setEditing(null);
    composerRef.current?.setText("");
  };
  const editQueued = async (item: OutboxEntry) => {
    const withdrawn = await chat.withdraw(item.requestId);
    if (withdrawn) composerRef.current?.restoreText(item.text);
  };
  const lastTurnActions = useMemo(
    () => (turn ? { at: turn.at, edit: editLast, retry: retryLast } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [turn?.at, turn?.text],
  );

  const pending = useMemo(() => (owner ? pendingApprovals(messages) : []), [owner, messages]);
  useAimApprovals(pending);
  const approvalCommands = useApprovalCommands("Chat");

  const bots = useBotsStore((s) => s.bots);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setHelp = useKeyCommands((s) => s.setHelp);
  const order = useMemo(() => {
    const { pinned, recent } = groupBots(bots);
    return [...pinned, ...recent];
  }, [bots]);
  const commands = useMemo<KeyCommand[]>(() => {
    const go = (step: 1 | -1) => {
      const at = order.findIndex((entry) => entry.id === bot.id);
      const next = order[at + step];
      if (next) navigate(`/chats/${next.id}`);
    };
    const nextNeedingYou = () => {
      const next = order.find(
        (entry) => entry.id !== bot.id && entry.approvals + entry.questions > 0,
      );
      if (next) navigate(`/chats/${next.id}`);
      else toast("No other bot needs you.");
    };
    return [
      { id: "next", group: "Go to", keys: "j", label: "Next bot", run: () => go(1) },
      { id: "prev", group: "Go to", keys: "k", label: "Previous bot", run: () => go(-1) },
      {
        id: "needs",
        group: "Go to",
        keys: "u",
        label: "Next bot that needs you",
        run: nextNeedingYou,
      },
      {
        id: "list",
        group: "Go to",
        keys: "[",
        label: "Show or hide the sidebar",
        run: () => toggleSidebar(),
      },
      {
        id: "compose",
        group: "Chat",
        keys: "c",
        label: "Write to the bot",
        run: () => composerRef.current?.focus(),
      },
      {
        id: "edit",
        group: "Chat",
        keys: "e",
        label: "Edit your last message",
        enabled: lastTurnActions !== null,
        run: () => lastTurnActions?.edit(),
      },
      {
        id: "retry",
        group: "Chat",
        keys: "t",
        label: "Run your last message again",
        enabled: lastTurnActions !== null,
        run: () => lastTurnActions?.retry(),
      },
      ...approvalCommands,
      {
        id: "reset",
        group: "Chat",
        keys: "R",
        label: "Reset context (start fresh)",
        enabled: owner && !resetting,
        run: () => void resetContext(),
      },
      {
        id: "stop",
        group: "Chat",
        keys: "Escape",
        label: "Stop the reply",
        enabled: busy,
        run: () => void chat.stop(),
      },
      { id: "keys", group: "Go to", keys: "?", label: "Show the keys", run: () => setHelp(true) },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    order,
    bot.id,
    navigate,
    toggleSidebar,
    busy,
    chat,
    setHelp,
    lastTurnActions,
    approvalCommands,
    owner,
    resetting,
    canReset,
  ]);
  useHotkey(
    "escape",
    () => {
      if (isDialogOpen() || isEditable(document.activeElement)) return;
      if (busy) void chat.stop();
    },
    { inFields: false },
  );

  const defaultModel = useBotsStore((s) => s.defaultModel);
  const model = models.find((m) => m.id === (bot.modelId ?? defaultModel));
  const composerEnabled = canAnswer && model !== undefined;
  const fallbackModel = fallbackModelId(defaultModel, models);

  const { dragging, dropHandlers } = useFileDrop(composerEnabled, composerRef);

  const changeModel = async (modelId: string) => {
    if (modelId === bot.modelId) return;
    try {
      adoptBot(await botsApi.update({ params: { id: bot.id }, body: { modelId } }));
    } catch (error) {
      toast.error(errorMessage(error, "Could not switch the model"));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <PageKeys commands={commands} />
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col" {...dropHandlers}>
        {dragging && <DropOverlay />}
        <ChatPaneHeader
          bot={bot}
          guest={!owner}
          onEditBot={onEditBot}
          live={live}
          canReset={canReset}
          resetting={resetting}
          onResetContext={owner ? () => void resetContext() : undefined}
          actions={headerActions}
        />

        {!canAnswer && (
          <ModelWarning anyEnabled={providers?.some((provider) => provider.enabled)} />
        )}

        <div
          className={cn("flex min-h-0 flex-1 flex-col", blank && "justify-center pb-[10vh]")}
          data-blank={blank || undefined}
        >
          {blank && (
            <div className="px-4 pb-4 text-center" data-testid="chat-intro">
              <h2 className="text-2xl font-normal">{bot.name}</h2>
              {bot.description && (
                <p className="text-muted-foreground mx-auto mt-2 max-w-md text-sm">
                  {bot.description}
                </p>
              )}
            </div>
          )}
          <div className={blank ? "hidden" : "contents"}>
            <LastTurnContext.Provider value={lastTurnActions}>
              <LiveBrowserContext.Provider value={liveBrowser}>
                <ChatSessionTranscript bot={bot} chat={chat} mode={LIVE_CHAT} />
              </LiveBrowserContext.Provider>
            </LastTurnContext.Provider>
          </div>

          {held.length > 0 && (
            <QueuedMessages
              held={held}
              waitingOnYou={waitsOnOwner(messages)}
              onWithdraw={(requestId) => void chat.withdraw(requestId)}
              onEdit={(item) => void editQueued(item)}
            />
          )}

          {editing && <EditingBanner onCancel={cancelEdit} />}

          <ChatComposer
            ref={composerRef}
            bot={bot}
            model={model}
            canAnswer={canAnswer}
            busy={busy && !waitsOnOwner(messages)}
            autoFocus={chat.health === "loading" ? null : !waitsOnOwner(messages)}
            onSend={send}
            onStop={chat.stop}
            onResetContext={owner ? resetContext : undefined}
            onUseDefaultModel={
              owner && fallbackModel && fallbackModel !== bot.modelId
                ? () => void changeModel(fallbackModel)
                : undefined
            }
            models={owner ? models : undefined}
            onModelChange={owner ? (modelId) => void changeModel(modelId) : undefined}
          />
        </div>
      </div>
      {artifactOpen && !live.showBrowser && !live.showComputer && (
        <ArtifactPanel botId={bot.id} owner={owner} />
      )}
      {live.showBrowser && (
        <BrowserPanel
          bot={bot}
          onClose={live.closeLive}
          tabs={live.liveTabs}
          layout={live.layout}
          onLayout={live.setLayout}
        />
      )}
      {live.showComputer && (
        <ComputerPanel
          bot={bot}
          onClose={live.closeLive}
          tabs={live.liveTabs}
          layout={live.layout}
          onLayout={live.setLayout}
        />
      )}
    </div>
  );
}
