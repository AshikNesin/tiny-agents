import type { Message } from "@earendil-works/pi-ai";
import {
  defineExtension,
  GenerationTask,
  hook,
  section,
  type Extension,
} from "@earendil-works/pi-durable";
import type { ToolHooks } from "./tool-hooks";
import type { ChatMessage } from "./types";

export type ModelMessage = Message;

export interface IncomingMessage {
  readonly conversationId: number;
  readonly text: string;
  readonly peer?: ChatMessage["peer"];
  readonly author?: ChatMessage["author"];
}

export type MessageAnswer = { text: string } | { refuse: string };

export interface ModelRequest {
  readonly conversationId: number;
  readonly messages: readonly ModelMessage[];
}

export interface AgentHooks extends ToolHooks {
  received?(message: IncomingMessage): MessageAnswer | void | Promise<MessageAnswer | void>;
  context?(turn: { conversationId: number }): string | undefined | Promise<string | undefined>;
  beforeModel?(
    request: ModelRequest,
  ):
    | { messages: readonly ModelMessage[] }
    | void
    | Promise<{ messages: readonly ModelMessage[] } | void>;
}

export class MessageRefusedError extends Error {
  constructor(
    readonly plugin: string,
    readonly reason: string,
  ) {
    super(`The ${plugin} plugin refused this message: ${reason}`);
    this.name = "MessageRefusedError";
  }
}

export async function receiveMessage(
  hooks: readonly AgentHooks[],
  message: IncomingMessage,
): Promise<string> {
  let text = message.text;
  for (const hook of hooks) {
    if (!hook.received) continue;
    const answer = await hook.received({ ...message, text });
    if (!answer) continue;
    if ("refuse" in answer) throw new MessageRefusedError(hook.id, answer.refuse);
    text = answer.text;
  }
  return text;
}

export const PLUGIN_HOOKS = "plugin-hooks";

export function createPluginHooksExtension(
  hooks: () => readonly AgentHooks[],
  report: (error: unknown) => void,
): Extension {
  const context = section(PLUGIN_HOOKS, async (input) => {
    const conversationId = Number(input.conversationId);
    const parts: string[] = [];
    for (const hook of hooks()) {
      if (!hook.context) continue;
      try {
        const text = await hook.context({ conversationId });
        if (text?.trim()) parts.push(text.trim());
      } catch (error) {
        report(new Error(`The ${hook.id} plugin's context failed`, { cause: error }));
      }
    }
    return parts.length > 0 ? parts.join("\n\n") : undefined;
  });
  return defineExtension({
    name: PLUGIN_HOOKS,
    sections: [context],
    hooks: [
      hook(GenerationTask, {
        beforeRequest: async ({ messages }, api) => {
          let current = messages;
          for (const plugin of hooks()) {
            if (!plugin.beforeModel) continue;
            try {
              const answer = await plugin.beforeModel({
                conversationId: Number(api.conversationId),
                messages: current,
              });
              if (answer) current = answer.messages;
            } catch (error) {
              report(new Error(`The ${plugin.id} plugin's model hook failed`, { cause: error }));
            }
          }
          return current === messages ? undefined : { messages: current };
        },
      }),
    ],
  });
}
