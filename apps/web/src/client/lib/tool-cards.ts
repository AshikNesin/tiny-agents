import { gatedCall } from "@tiny-agents/agent/wire";
import type { ChatToolCall } from "./chat-types";
import { useSlot } from "./use-owner-web-plugins";
import { ToolCards, type PluginToolCard } from "./web-slots";

export function usePluginToolCard(): (call: ChatToolCall) => PluginToolCard | undefined {
  const cards = useSlot(ToolCards);
  return (call) => {
    const { name } = gatedCall(call);
    return cards.find((card) => card.tool === name);
  };
}
