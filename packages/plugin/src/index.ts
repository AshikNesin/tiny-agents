import type {
  AgentHooks,
  Capability,
  ChatState,
  IncomingMessage,
  MessageAnswer,
  ModelMessage,
  ModelProvider,
  ModelRequest,
  ToolHooks,
} from "@tiny-agents/agent";

export const PLUGIN_CONTRACT = 1;

export interface TurnEnded {
  readonly conversationId: number;
  readonly startedAt?: number;
  chat(): Promise<ChatState>;
}

export interface ToolFinished {
  readonly conversationId: number;
  readonly name: string;
  readonly isError: boolean;
}

export interface ApprovalEvent {
  readonly conversationId: number;
  readonly taskId: number;
  readonly tool?: string;
}

export interface QuestionEvent {
  readonly conversationId: number;
  readonly taskId: number;
}

export interface Listeners {
  "message.received"?(message: IncomingMessage): unknown;
  "turn.started"?(turn: { conversationId: number }): unknown;
  "turn.ended"?(turn: TurnEnded): unknown;
  "tool.finished"?(tool: ToolFinished): unknown;
  "approval.waiting"?(approval: ApprovalEvent): unknown;
  "approval.answered"?(approval: ApprovalEvent): unknown;
  "question.waiting"?(question: QuestionEvent): unknown;
  "question.answered"?(question: QuestionEvent): unknown;
}

export type ListenerEvent = keyof Listeners;

export interface ChannelMessage {
  botId: string;
  requestId: string;
  text: string;
}

export interface ChannelPost {
  botId: string;
  requestId: string;
  text: string;
  context: string;
}

export interface UnattendedStart {
  botId: string;
  requestId: string;
  text: string;
  guidance: string;
  budgetTokens: number;
  tools?: readonly string[];
  allow?: readonly string[];
  model?: string | null;
  created?(conversationId: number): Promise<void>;
}

export interface Channel {
  send(message: ChannelMessage): Promise<{ conversationId: number }>;
  post(message: ChannelPost): Promise<{ conversationId: number }>;
  startUnattended(run: UnattendedStart): Promise<{ conversationId: number }>;
}

export interface Started {
  on?: Listeners;
  stop?(): void | Promise<void>;
}

export interface Gift<Value = unknown> {
  readonly slot: string;
  readonly value: Value;
}

export interface Slot<Value> {
  readonly id: string;
  give(value: Value): Gift<Value>;
}

const SLOT_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;

export function slot<Value>(id: string): Slot<Value> {
  if (!SLOT_ID.test(id)) {
    throw new Error(
      `Slot id "${id}" must be lowercase words of letters, digits and dashes, joined by dots.`,
    );
  }
  return { id, give: (value) => ({ slot: id, value }) };
}

export interface Given<Value> {
  readonly plugin: string;
  readonly value: Value;
}

export function readSlot<Value>(
  plugins: readonly { id: string; give?: readonly Gift[] }[],
  from: Slot<Value>,
): Given<Value>[] {
  return plugins.flatMap((plugin) =>
    (plugin.give ?? [])
      .filter((gift) => gift.slot === from.id)
      .map((gift) => ({ plugin: plugin.id, value: gift.value as Value })),
  );
}

export interface ToolsetDefaults {
  readonly bots?: readonly string[];
}

export interface PluginParts<Host, Surface, Tools = void, Switch extends string = string> {
  id: string;
  toolsets?(input: Tools): readonly Capability[];
  feature?: Switch;
  defaults?: ToolsetDefaults;
  inference?(): readonly ModelProvider[];
  tools?: Omit<ToolHooks, "id">;
  messages?: {
    received?(message: IncomingMessage): MessageAnswer | void | Promise<MessageAnswer | void>;
  };
  context?(turn: { conversationId: number }): string | undefined | Promise<string | undefined>;
  model?: {
    before?(
      request: ModelRequest,
    ):
      | { messages: readonly ModelMessage[] }
      | void
      | Promise<{ messages: readonly ModelMessage[] } | void>;
  };
  surface?: Surface;
  give?: readonly Gift[];
  start?(host: Host): Started | void;
}

export interface Plugin<
  Host,
  Surface,
  Tools = void,
  Switch extends string = string,
> extends PluginParts<Host, Surface, Tools, Switch> {
  contract: number;
}

export function definePlugin<Host, Surface, Tools = void, Switch extends string = string>(
  parts: PluginParts<Host, Surface, Tools, Switch>,
): Plugin<Host, Surface, Tools, Switch> {
  return { ...parts, contract: PLUGIN_CONTRACT };
}

const ID = /^[a-z][a-z0-9-]*$/;

export function checkPlugins<P extends Plugin<never, unknown, never>>(
  plugins: readonly P[],
): readonly P[] {
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (!ID.test(plugin.id)) {
      throw new Error(`Plugin id "${plugin.id}" must be lowercase letters, digits and dashes.`);
    }
    if (seen.has(plugin.id)) throw new Error(`Two plugins share the id "${plugin.id}".`);
    seen.add(plugin.id);
    if (plugin.contract !== PLUGIN_CONTRACT) {
      throw new Error(
        `The ${plugin.id} plugin was built for plugin contract ${plugin.contract}, and this core runs contract ${PLUGIN_CONTRACT}. Update the plugin or the core.`,
      );
    }
  }
  return plugins;
}

export function hooksOf<P extends Plugin<never, unknown, never>>(
  plugins: readonly P[],
): AgentHooks[] {
  return plugins.flatMap((plugin) => {
    const hooks: AgentHooks = {
      id: plugin.id,
      ...(plugin.tools?.before ? { before: plugin.tools.before } : {}),
      ...(plugin.tools?.after ? { after: plugin.tools.after } : {}),
      ...(plugin.messages?.received ? { received: plugin.messages.received } : {}),
      ...(plugin.context ? { context: plugin.context } : {}),
      ...(plugin.model?.before ? { beforeModel: plugin.model.before } : {}),
    };
    return Object.keys(hooks).length > 1 ? [hooks] : [];
  });
}
