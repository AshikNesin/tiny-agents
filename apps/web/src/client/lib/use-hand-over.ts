import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { TaskHandOver } from "../../shared/api/tasks";
import { useTaskMutations } from "../queries/tasks";
import { useBotsStore } from "../store/bots";
import { errorMessage } from "./errors";
import { TASKS_KEY } from "./tasks-api";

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
  const client = useQueryClient();
  const mutations = useTaskMutations();
  const botCount = useBotsStore((s) => s.bots.length);
  const refresh = () => client.invalidateQueries({ queryKey: TASKS_KEY });

  const moveTo = async (id: string, to: { id: string; name: string }) => {
    try {
      await mutations.move.mutateAsync({ id, botId: to.id });
      await refresh();
      toast.success(`Moved to ${to.name}`);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to move the task"));
    }
  };

  return async ({ text, botId, watch }) => {
    try {
      const { task, routed, alternative } = await mutations.handOver.mutateAsync({
        text,
        ...(botId === null ? {} : { botId }),
        ...(watch ? { watch: true } : {}),
      });
      await refresh();
      toast.success(ROUTED_TEXT[routed](task.bot?.name ?? "a bot", botCount), {
        description: task.title,
        action: { label: "Open", onClick: () => navigate(`/tasks/${task.id}`) },
        ...(alternative
          ? {
              cancel: {
                label: `Move to ${alternative.name}`,
                onClick: () => void moveTo(task.id, alternative),
              },
            }
          : {}),
      });
      return true;
    } catch (error) {
      toast.error(errorMessage(error, "Failed to hand this over"));
      return false;
    }
  };
}
