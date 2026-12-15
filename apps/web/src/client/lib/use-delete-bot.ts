import { matchPath, useLocation, useNavigate } from "react-router-dom";
import type { BotListEntry } from "../../shared/api/bots";
import { useBotsStore } from "../store/bots";

export function useDeleteBot(): (bot: Pick<BotListEntry, "id" | "name" | "isDefault">) => void {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const deleteBot = useBotsStore((s) => s.deleteBot);
  return (bot) => {
    deleteBot(bot);
    if (matchPath("/chats/:botId", pathname)?.params.botId === bot.id) {
      navigate("/chats", { replace: true });
    }
  };
}
