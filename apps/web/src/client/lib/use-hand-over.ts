import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import type { TaskHandOver } from "../../shared/api/tasks";
import { useTaskActions } from "../queries/tasks";
import { useBotsStore } from "../store/bots";

const ROUTED_TEXT: Record<TaskHandOver["routed"], (bot: string, botCount: number) => string> = {
  chosen: (bot) => `Handed to ${bot}`,
  matched: (bot) => `Handed to ${bot}, the closest match`,
  default: (bot) => `Handed to ${bot}, your default bot`,
  usual: (bot, botCount) =>
    botCount > 1 ? `Handed to ${bot}, who takes most of your work` : `Handed to ${bot}`,
};

export interface HandOverRequest {
  text: string;
  botId: string | null;
  watch?: boolean;
}

export function useHandOver(): (request: HandOverRequest) => Promise<boolean> {
  const navigate = useNavigate();
  const actions = useTaskActions();
  const botCount = useBotsStore((s) => s.bots.length);

  return async ({ text, botId, watch }) => {
    const handed = await actions.handOver({
      text,
      ...(botId === null ? {} : { botId }),
      ...(watch ? { watch: true } : {}),
    });
    if (!handed) return false;
    const { task, routed, alternative } = handed;
    toast.success(ROUTED_TEXT[routed](task.bot?.name ?? "a bot", botCount), {
      description: task.title,
      action: { label: "Open", onClick: () => navigate(`/tasks/${task.id}`) },
      ...(alternative
        ? {
            cancel: {
              label: `Move to ${alternative.name}`,
              onClick: () => void actions.move(task, alternative.id),
            },
          }
        : {}),
    });
    return true;
  };
}
