import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { isDialogOpen, isEditable, useHotkey } from "@groot/ui/hotkeys";
import { toast } from "sonner";
import type { Bot } from "../../shared/api/bots";
import type { CatalogModel } from "../../shared/api/models";
import { botsApi } from "../lib/bots-api";
import { useBotsStore } from "../store/bots";
import type { OwnerSubmission } from "../store/chats";
import { useChat } from "../store/use-chat";
import { useUiStore } from "../store/ui";
import { useViewer, viewerRole } from "../queries/viewer";
import { BrowserPanel } from "./BrowserPanel";
import { ComputerPanel } from "./ComputerPanel";
import { ArtifactPanel } from "./artifacts/ArtifactPanel";
import { useArtifactFollow } from "./artifacts/use-artifact-follow";
import { useArtifactPanel } from "../store/artifacts";
import { ChatComposer, type ChatComposerHandle } from "./ChatComposer";
import { ChatScrollerProvider, ChatSessionTranscript } from "./ChatSessionTranscript";
import { LIVE_CHAT } from "../lib/chat-mode";
import { isEcho } from "../lib/chat-session";
import { useMessageScroller } from "./ui/message-scroller";
import { errorMessage } from "../lib/errors";
import { ChatPaneHeader } from "./chat-pane/ChatPaneHeader";
import { ModelWarning } from "./chat-pane/ChatPaneNotices";
import { YoloConfirmDialog } from "./chat-pane/ChatPaneConfirmations";
import { DropOverlay, useFileDrop } from "./chat-pane/file-drop";
import { useLiveViews } from "./chat-pane/live-views";
import { QueuedMessages } from "./chat-pane/QueuedMessages";
import { useHistoryMenu } from "./chat-pane/use-history-menu";
import { PageKeys, useKeyCommands, type KeyCommand } from "./keys";
import { groupBots } from "../lib/bot-groups";
import { lastTurn, type LastTurn } from "../lib/chat-history";
import { LastTurnContext } from "./chat-message/last-turn";
import { LiveBrowserContext } from "./chat-message/LiveBrowserCard";
import { liveBrowserCall } from "../lib/browser-panel";
import { EditingBanner } from "./chat-pane/ChatPaneNotices";

interface ChatPaneProps {
  bot: Bot;
  models: CatalogModel[];
  canAnswer: boolean;
  onEditBot: () => void;
  onOpenMenu?: () => void;
  headerActions?: ReactNode;
}

export function ChatPane(props: ChatPaneProps) {
  return (
    <ChatScrollerProvider mode={LIVE_CHAT}>
      <ChatPaneBody {...props} />
    </ChatScrollerProvider>
  );
}

function ChatPaneBody({
  bot,
  models,
  canAnswer,
  onEditBot,
  onOpenMenu,
  headerActions,
}: ChatPaneProps) {
  const providers = useBotsStore((s) => s.providers);
  const adoptBot = useBotsStore((s) => s.adoptBot);
  const chat = useChat(bot.id);
  const { messages, busy, yolo } = chat;
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const [confirmYolo, setConfirmYolo] = useState(false);
  const role = viewerRole(useViewer());
  const owner = role === "owner";
  const [menuView, setMenuView] = useHistoryMenu();
  const composerRef = useRef<ChatComposerHandle>(null);
  const scroller = useMessageScroller();

  const held = chat.outbox.filter((entry) => !isEcho(entry));
  const setYolo = async (on: boolean) => {
    setConfirmYolo(false);
    await chat.setYolo(on);
  };
  const canReset = owner && (messages.length > 0 || chat.outbox.length > 0);
  const newChat = async () => {
    try {
      adoptBot(await botsApi.reset({ params: { id: bot.id } }));
    } catch (error) {
      toast.error(errorMessage(error, "Failed to start a new chat"));
    }
  };
  const newChatRef = useRef(newChat);
  useEffect(() => {
    newChatRef.current = newChat;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.key.toLowerCase() !== "o") return;
      e.preventDefault();
      if (canReset) void newChatRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canReset]);

  const live = useLiveViews(bot, messages);
  const liveCallId = owner && !live.showBrowser ? liveBrowserCall(messages) : null;
  const liveBrowser = useMemo(
    () => (liveCallId ? { botId: bot.id, callId: liveCallId } : null),
    [bot.id, liveCallId],
  );
  useArtifactFollow(bot.id, messages, chat.health !== "loading");
  const artifactOpen = useArtifactPanel((s) => s.open !== null);

  const [editing, setEditing] = useState<LastTurn | null>(null);
  const turn = owner && !busy ? lastTurn(messages) : null;
  const rewindTo = async (at: string) =>
    adoptBot(await botsApi.rewind({ params: { id: bot.id }, body: { at } }));

  const send = async (submission: OwnerSubmission) => {
    scroller.scrollToEnd({ behavior: "auto" });
    if (editing) {
      try {
        await rewindTo(editing.at);
      } catch (error) {
        toast.error(errorMessage(error, "Could not go back to that message"));
        return "restored" as const;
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
  const lastTurnActions = useMemo(
    () => (turn ? { at: turn.at, edit: editLast, retry: retryLast } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [turn?.at, turn?.text],
  );

  const navigate = useNavigate();
  const bots = useBotsStore((s) => s.bots);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const setHelp = useKeyCommands((s) => s.setHelp);
  const order = useMemo(() => {
    const { needsYou, working, pinned, recent } = groupBots(bots);
    return [...needsYou, ...working, ...pinned, ...recent];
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
        run: () => toggleSidebar("chat"),
      },
      {
        id: "compose",
        group: "Chat",
        keys: "c",
        label: "Write to the bot",
        run: () => composerRef.current?.focus(),
      },
      {
        id: "history",
        group: "Chat",
        keys: "h",
        label: "Past chats",
        enabled: owner,
        run: () => setMenuView("history"),
      },
      {
        id: "new-chat",
        group: "Chat",
        keys: "n",
        label: "Start a new chat",
        enabled: canReset,
        run: () => void newChatRef.current(),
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
  }, [
    order,
    bot.id,
    navigate,
    toggleSidebar,
    owner,
    setMenuView,
    canReset,
    busy,
    chat,
    setHelp,
    lastTurnActions,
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

  const { dragging, dropHandlers } = useFileDrop(composerEnabled, composerRef);

  const changeModel = async (modelId: string) => {
    if (modelId === bot.modelId) return;
    try {
      adoptBot(await botsApi.update({ params: { id: bot.id }, body: { modelId } }));
    } catch (error) {
      toast.error(errorMessage(error, "Could not switch the model"));
    }
  };

  const newChatFromComposer = () => {
    if (!owner || chat.health === "loading") return false;
    if (canReset) void newChat();
    return true;
  };

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <PageKeys commands={commands} />
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col" {...dropHandlers}>
        {dragging && <DropOverlay />}
        <ChatPaneHeader
          bot={bot}
          guest={!owner}
          menuView={menuView}
          onMenuViewChange={setMenuView}
          onEditBot={onEditBot}
          live={live}
          canReset={canReset}
          onOpenMenu={onOpenMenu ?? (() => setMobileOpen(true))}
          onNewChat={() => void newChat()}
          actions={headerActions}
        />

        {!canAnswer && (
          <ModelWarning anyEnabled={providers?.some((provider) => provider.enabled)} />
        )}

        <LastTurnContext.Provider value={lastTurnActions}>
          <LiveBrowserContext.Provider value={liveBrowser}>
            <ChatSessionTranscript bot={bot} chat={chat} mode={LIVE_CHAT} />
          </LiveBrowserContext.Provider>
        </LastTurnContext.Provider>

        {held.length > 0 && (
          <QueuedMessages held={held} onWithdraw={(requestId) => void chat.withdraw(requestId)} />
        )}

        {editing && <EditingBanner onCancel={cancelEdit} />}

        <ChatComposer
          ref={composerRef}
          models={models}
          onModelChange={owner ? changeModel : undefined}
          bot={bot}
          model={model}
          canAnswer={canAnswer}
          busy={busy}
          onSend={send}
          onStop={chat.stop}
          onEditBot={onEditBot}
          onNewChat={role === "guest" ? undefined : newChatFromComposer}
          yolo={yolo}
          onYoloChange={
            owner ? (on) => (on ? setConfirmYolo(true) : void setYolo(false)) : undefined
          }
        />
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

      <YoloConfirmDialog
        botName={bot.name}
        open={confirmYolo}
        onOpenChange={setConfirmYolo}
        onTurnOn={() => void setYolo(true)}
      />
    </div>
  );
}
