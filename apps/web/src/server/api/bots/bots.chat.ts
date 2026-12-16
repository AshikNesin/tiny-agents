import { Boom, type HttpError } from "@groot/core/errors";
import {
  ApprovalNotPendingError,
  CredentialRequestNotPendingError,
  InvalidAnswersError,
  QuestionNotPendingError,
  type AgentRuntime,
  type ChatToolCall,
  type ConversationRef,
  type OwnerAnswer,
} from "@tiny-agents/agent";
import { gatedCall } from "@tiny-agents/agent/wire";
import type { ApprovalIntent } from "../../../shared/api/bots";
import { requireApprovalAnswer, type Viewer } from "../people/access";
import {
  conversationRef,
  findBotRow,
  toBot,
  type Bot,
  type BotWithLinks,
} from "./bots.conversation";
import { allow } from "./tool-permissions";
import { writeIntent } from "./tool-intent";

const OWNER_WAIT_ERRORS: ReadonlyArray<
  readonly [new (...args: never[]) => Error, (error: Error) => HttpError]
> = [
  [ApprovalNotPendingError, (error) => Boom.conflict(error.message)],
  [QuestionNotPendingError, (error) => Boom.conflict(error.message)],
  [InvalidAnswersError, (error) => Boom.badRequest(error.message)],
  [
    CredentialRequestNotPendingError,
    () => Boom.notFound("This request was answered, cancelled or expired"),
  ],
];

export function ownerWaitError(error: unknown): unknown {
  for (const [type, toHttp] of OWNER_WAIT_ERRORS) {
    if (error instanceof type) return toHttp(error);
  }
  return error;
}

export async function onOwnerWait<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    throw ownerWaitError(error);
  }
}

export type BotChatRuntime = Pick<
  AgentRuntime,
  | "readChat"
  | "readChatPage"
  | "abort"
  | "withdraw"
  | "decideApproval"
  | "setYolo"
  | "answerQuestions"
  | "pendingQuestions"
  | "dismissQuestions"
  | "configure"
  | "catalog"
> &
  Partial<Pick<AgentRuntime, "listCapabilities">>;

export interface ApprovalChoice {
  decision: "approved" | "denied";
  alwaysAllow?: string;
  everyBot?: boolean;
  grant?: boolean;
}

export interface BotChat {
  readonly row: BotWithLinks;
  readonly bot: Bot;
  readonly ref: ConversationRef;
  read(): ReturnType<AgentRuntime["readChat"]>;
  page(query: { before: string; limit: number }): ReturnType<AgentRuntime["readChatPage"]>;
  abort(): Promise<void>;
  withdraw(requestId: string): Promise<{ withdrawn: true }>;
  decide(taskId: number, choice: ApprovalChoice, viewer: Viewer): Promise<void>;
  intent(taskId: number): Promise<ApprovalIntent>;
  setYolo(on: boolean, ownerId: number): ReturnType<AgentRuntime["setYolo"]>;
  answer(taskId: number, answers: OwnerAnswer[] | null, answeredBy?: string): Promise<void>;
  dismissPendingQuestions(): Promise<void>;
}

async function rememberApproval(
  bot: Bot,
  input: ApprovalChoice,
  waitingCall: () => Promise<ChatToolCall | undefined>,
  rt: BotChatRuntime,
  ref: ConversationRef,
): Promise<void> {
  const waiting =
    input.decision === "approved" && input.alwaysAllow ? await waitingCall() : undefined;
  const call = waiting && { ...waiting, name: gatedCall(waiting).name };
  if (!call) return;
  if (call.name !== input.alwaysAllow) {
    throw Boom.badRequest(
      `"Always allow" must name the tool being approved (${call.name})`,
      undefined,
      "ALWAYS_ALLOW_MISMATCH",
    );
  }
  if (call.vault) throw Boom.badRequest("Vault uses can't be always allowed");
  await allow(bot, call.name, input.everyBot ? "everyBot" : "bot", rt, ref);
}

function conversationOf(row: BotWithLinks, conversationId: string, rt: BotChatRuntime): BotChat {
  const ref = conversationRef(conversationId);
  const bot = toBot(row);
  const waitingCall = async (taskId: number) =>
    (await rt.readChat(ref)).messages
      .flatMap((message) => message.toolCalls ?? [])
      .find((call) => call.taskId === taskId);
  return {
    row,
    bot,
    ref,
    read: () => rt.readChat(ref),
    async page(query) {
      const page = await rt.readChatPage(ref, query);
      if (!page) throw Boom.badRequest("Unknown message cursor");
      return page;
    },
    abort: () => rt.abort(ref),
    withdraw: (requestId) => withdrawFromConversation(rt, ref, requestId),
    async decide(taskId, choice, viewer) {
      const call = () => waitingCall(taskId);
      await requireApprovalAnswer(viewer, choice, call);
      await rememberApproval(bot, choice, call, rt, ref);
      await onOwnerWait(() =>
        choice.grant
          ? rt.decideApproval(ref, taskId, choice.decision, { grant: true })
          : rt.decideApproval(ref, taskId, choice.decision),
      );
    },
    async intent(taskId) {
      const call = await waitingCall(taskId);
      if (!call) throw Boom.notFound("No such approval");
      return { intent: await writeIntent(call, { id: bot.id, modelId: bot.modelId }) };
    },
    setYolo: (on, ownerId) => rt.setYolo(ref, on, ownerId),
    answer: (taskId, answers, answeredBy) =>
      onOwnerWait(() => rt.answerQuestions(ref, taskId, answers, { answeredBy })),
    async dismissPendingQuestions() {
      if (rt.pendingQuestions(ref) > 0) await rt.dismissQuestions(ref);
    },
  };
}

async function withdrawFromConversation(
  rt: Pick<AgentRuntime, "withdraw">,
  ref: ConversationRef,
  requestId: string,
): Promise<{ withdrawn: true }> {
  const outcome = await rt.withdraw(ref, requestId);
  if (outcome === "not_found") throw Boom.notFound("Message not found");
  if (outcome !== "withdrawn") throw Boom.conflict("Message is no longer queued");
  return { withdrawn: true };
}

export async function openBotChat(id: string, rt: BotChatRuntime): Promise<BotChat> {
  const row = await findBotRow(id);
  return conversationOf(row, row.conversationId, rt);
}

export async function openConversation(
  botId: string,
  conversationId: string,
  rt: BotChatRuntime,
): Promise<BotChat> {
  return conversationOf(await findBotRow(botId), conversationId, rt);
}
