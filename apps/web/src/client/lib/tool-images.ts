import { createContext, useContext } from "react";
import { pastChatToolImage, toolImage } from "../../shared/api/bots";
import { taskToolImage } from "../../shared/api/tasks";
import { pageUrl } from "./endpoint-client";

export type ToolImageUrl = (callId: string) => string;

export const ToolImageContext = createContext<ToolImageUrl | undefined>(undefined);

export function useToolImageUrl(): ToolImageUrl | undefined {
  return useContext(ToolImageContext);
}

export function toolImageUrl(botId: string, chatId: string | undefined): ToolImageUrl {
  return (callId) =>
    chatId
      ? pageUrl(pastChatToolImage, { id: botId, chatId, callId })
      : pageUrl(toolImage, { id: botId, callId });
}

export function taskToolImageUrl(taskId: string): ToolImageUrl {
  return (callId) => pageUrl(taskToolImage, { id: taskId, callId });
}
