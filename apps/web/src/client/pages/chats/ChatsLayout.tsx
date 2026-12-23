import { useEffect, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Bot } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import { useViewer, viewerRole } from "../../queries/viewer";
import { toast } from "sonner";
import { errorMessage } from "../../lib/errors";
import { landingBotId, rememberLastBot } from "../../lib/last-bot";
import { useFocusParam } from "../../lib/focus-param";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/media-query";
import { ChatPane } from "../../components/ChatPane";
import { PastChatPane } from "../../../core-plugins/past-chats/web/public";
import { BotsSection } from "../../components/shell/BotsSection";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";
import { ChatSkeleton } from "../../components/shell/PageSkeleton";

export function ChatWorkspace() {
  const { botId, chatId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const bots = useBotsStore((s) => s.bots);
  const role = viewerRole(useViewer());
  const loading = useBotsStore((s) => s.loading);
  const models = useBotsStore((s) => s.models);
  const canAnswer = useBotsStore((s) => s.canAnswer);
  const openCreateBot = useUiStore((s) => s.openCreateBot);
  const openEditBot = useUiStore((s) => s.openEditBot);
  const loadBot = useBotsStore((s) => s.loadBot);
  useFocusParam();

  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    openCreateBot();
    const next = new URLSearchParams(searchParams);
    next.delete("new");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, openCreateBot]);

  const currentListBot = useMemo(() => bots.find((b) => b.id === botId) ?? null, [bots, botId]);
  const currentId = currentListBot?.id;
  const currentConversation = currentListBot?.conversationId;

  const fullBot = useBotsStore((s) => (currentId ? (s.fullBots[currentId] ?? null) : null));
  useEffect(() => {
    if (!currentId) return;
    void loadBot(currentId, { fresh: true }).catch((error: unknown) =>
      toast.error(errorMessage(error, "Failed to load the bot")),
    );
  }, [currentId, currentConversation, loadBot]);

  const noBots = bots.length === 0 && !loading;
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const loaded = !loading && bots.length > 0;

  useEffect(() => {
    if (currentId) rememberLastBot(currentId);
  }, [currentId]);

  useEffect(() => {
    if (role === "loading" || !loaded || currentId) return;
    if (!desktop && !botId) return;
    const target = desktop ? landingBotId(bots) : null;
    navigate(target ? `/chats/${target}` : "/chats", { replace: true });
  }, [role, loaded, currentId, desktop, botId, bots, navigate]);

  return (
    <div className="h-full min-h-0">
      {(botId || desktop) && !fullBot && (loading || currentListBot) ? (
        <ChatSkeleton />
      ) : fullBot && currentListBot && chatId ? (
        <PastChatPane key={`${fullBot.id}-${chatId}`} bot={fullBot} chatId={chatId} />
      ) : fullBot && currentListBot ? (
        <ChatPane
          key={fullBot.id}
          bot={fullBot}
          models={models}
          canAnswer={canAnswer}
          onEditBot={() => void openEditBot(fullBot.id)}
        />
      ) : (
        <div className="flex h-full flex-col">
          <PageHeader title="Chats" phoneOnly />
          {!noBots && (
            <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
              <BotsSection bots={bots} activeId={null} />
            </div>
          )}
          {noBots && (
            <EmptyState
              icon={Bot}
              title="No bots yet"
              description="A bot is an AI agent you chat with and hand work to."
              action={<Button onClick={openCreateBot}>Create your first bot</Button>}
              className="min-h-0 flex-1"
            />
          )}
        </div>
      )}
    </div>
  );
}
