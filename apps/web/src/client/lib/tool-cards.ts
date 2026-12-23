import { createElement, type ReactNode } from "react";
import { gatedCall } from "@tiny-agents/agent/wire";
import { webGifts } from "../plugins";
import type { ChatToolCall } from "./chat-types";
import { ToolCards } from "./web-slots";

const given = (call: ChatToolCall) => {
  const { name } = gatedCall(call);
  return webGifts(ToolCards).find((card) => card.tool === name);
};

export function hasPluginToolCard(call: ChatToolCall): boolean {
  return given(call) !== undefined;
}

export function pluginToolCard(call: ChatToolCall): ReactNode {
  const found = given(call);
  return found ? createElement(found.card, { call }) : null;
}
