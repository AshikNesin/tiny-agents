import type { AppContext } from "@groot/core/types";
import type { ToolImage } from "@tiny-agents/agent";
import { onModelsChanged } from "../models/models.config";
import { onChatPosted } from "./bots.events";
import { reply, routes } from "../routes";
import { parseBody, parseQuery, parseStringParam } from "@groot/core/utils/controller.utils";
import { Boom } from "@groot/core/errors";
import { getAgentRuntime } from "./bots.runtime";
import { getConnectionManager } from "../../../core-plugins/connections/server/public";
import { listBots } from "./bots.list";
import * as botsService from "./bots.service";
import * as toolPermissions from "./tool-permissions";
import * as chatsService from "./chats.service";
import * as pastChats from "./chats.history";
import { openSse } from "../streams/streams.sse";
import { followBotChat } from "./bots.stream";
import {
  countsAsWatching,
  followsConversation,
  requireAttachable,
  seesConnections,
} from "../people/access";
import {
  botEndpoints as E,
  botStreams as S,
  pastChatToolImage,
  toolImage,
} from "../../../shared/api/bots";
import {
  answerQuestionsSchema,
  approvalSchema,
  chatHistorySchema,
  chatSearchSchema,
  createBotSchema,
  defaultBotSchema,
  pinBotSchema,
  rewindChatSchema,
  yoloSchema,
  updateBotSchema,
  sendMessageSchema,
} from "./bots.schema";
import { onPluginChange } from "../plugin-events";

const router = routes();

function parseTaskId(value: string | undefined): number {
  const taskId = Number(parseStringParam(value, "taskId"));
  if (!Number.isInteger(taskId) || taskId <= 0) throw Boom.badRequest("Invalid taskId");
  return taskId;
}

router.on(E.models, (c) => {
  const catalog = getAgentRuntime().catalog;
  return reply(c, {
    models: catalog.list({ type: "chat" }),
    defaultModelId: catalog.forRole("bot_default")?.id ?? null,
    canAnswer: catalog.canAnswer(),
    providers: catalog.providers(),
  });
});

router.on(E.capabilities, (c) => {
  return reply(c, { capabilities: getAgentRuntime().listCapabilities() });
});

router.on(S.events, (c) => {
  const viewer = c.get("viewer");
  const follows = (conversation: string) => followsConversation(viewer, conversation);
  return openSse(c, (sse) => {
    const runtime = getAgentRuntime();
    sse.write({
      type: "activity",
      busy: runtime.busyConversations().map(String).filter(follows),
    });
    sse.onClose(
      runtime.onActivity((change) => {
        const conversation = String(change.conversation);
        if (!follows(conversation)) return;
        sse.write({
          type: "activity",
          conversation,
          busy: change.busy,
          approvals: change.approvals,
          questions: change.questions,
        });
      }),
    );
    sse.onClose(onModelsChanged(() => sse.write({ type: "models.changed" })));
    sse.onClose(
      onChatPosted((conversation) => {
        if (follows(conversation)) sse.write({ type: "chat.posted", conversation });
      }),
    );
    if (viewer.kind === "owner") {
      sse.onClose(onPluginChange((change) => sse.write(change)));
    }
    if (!seesConnections(viewer)) return;
    sse.onClose(
      getConnectionManager().onChange((id, state) => {
        sse.write({ type: "connection", id, ...state });
      }),
    );
  });
});

router.on(S.chat, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const bot = await botsService.getBot(id);
  const watched = countsAsWatching(c.get("viewer"));
  return openSse(
    c,
    async (sse) => sse.onClose(await followBotChat(bot, sse, undefined, { watched })),
    { botId: bot.id },
  );
});

router.on(E.create, "signedIn", async (c) => {
  const payload = await parseBody(c, createBotSchema);
  return reply(c, await botsService.createBot(payload), 201);
});

router.on(E.list, async (c) => {
  return reply(c, await listBots(getAgentRuntime(), c.get("viewer")));
});

router.on(E.get, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await botsService.getBot(id));
});

router.on(E.update, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, updateBotSchema);
  return reply(c, await botsService.updateBot(id, payload));
});

router.on(E.remove, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await botsService.deleteBot(id));
});

router.on(E.history, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const query = parseQuery(c, chatHistorySchema);
  return reply(c, await chatsService.chatHistory(id, query));
});

router.on(E.searchChat, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { q } = parseQuery(c, chatSearchSchema);
  return reply(c, await chatsService.searchChat(id, q));
});

router.on(E.send, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, sendMessageSchema);
  const viewer = c.get("viewer");
  await requireAttachable(viewer, payload.attachments ?? []);
  await chatsService.sendMessage(id, payload, viewer);
  return reply(c, { submitted: true });
});

router.on(E.tools, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await chatsService.botToolChoices(id));
});

router.on(E.withdraw, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const requestId = parseStringParam(c.req.param("requestId"), "requestId");
  return reply(c, await chatsService.withdrawMessage(id, { requestId }, c.get("viewer")));
});

router.on(E.abort, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  await chatsService.abortReply(id);
  return reply(c, { aborted: true });
});

router.on(E.reset, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await chatsService.resetConversation(id));
});

router.on(E.resetContext, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await chatsService.resetContext(id));
});

router.on(E.rewind, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { at } = await parseBody(c, rewindChatSchema);
  return reply(c, await chatsService.rewindChat(id, at));
});

function imageReply(c: AppContext, image: ToolImage) {
  const bytes = Buffer.from(image.data, "base64");
  return c.body(bytes, 200, {
    "X-Content-Type-Options": "nosniff",
    "Content-Type": image.mimeType,
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Length": String(bytes.byteLength),
  });
}

router.on(toolImage, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const callId = parseStringParam(c.req.param("callId"), "callId");
  return imageReply(c, await chatsService.toolImage(id, callId));
});

router.on(pastChatToolImage, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const chatId = parseStringParam(c.req.param("chatId"), "chatId");
  const callId = parseStringParam(c.req.param("callId"), "callId");
  return imageReply(c, await pastChats.pastChatToolImage(id, chatId, callId, getAgentRuntime()));
});

router.on(E.pastChats, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  await botsService.getBot(id);
  return reply(c, { chats: await pastChats.listPastChats(id) });
});

router.on(E.pastChat, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const chatId = parseStringParam(c.req.param("chatId"), "chatId");
  return reply(c, await pastChats.readPastChat(id, chatId, getAgentRuntime()));
});

router.on(E.pastChatHistory, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const chatId = parseStringParam(c.req.param("chatId"), "chatId");
  const query = parseQuery(c, chatHistorySchema);
  return reply(c, await pastChats.pastChatPage(id, chatId, query, getAgentRuntime()));
});

router.on(E.continuePastChat, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const chatId = parseStringParam(c.req.param("chatId"), "chatId");
  return reply(c, await chatsService.continuePastChat(id, chatId));
});

router.on(E.deletePastChat, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const chatId = parseStringParam(c.req.param("chatId"), "chatId");
  return reply(c, await pastChats.deletePastChat(id, chatId));
});

router.on(E.decideApproval, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const taskId = parseTaskId(c.req.param("taskId"));
  const payload = await parseBody(c, approvalSchema);
  await chatsService.decideApproval(id, { taskId, ...payload }, getAgentRuntime(), c.get("viewer"));
  return reply(c, { decided: payload.decision });
});

router.on(E.approvalIntent, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const taskId = parseTaskId(c.req.param("taskId"));
  return reply(c, await chatsService.approvalIntent(id, taskId, getAgentRuntime()));
});

router.on(E.answerQuestions, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const taskId = parseTaskId(c.req.param("taskId"));
  const payload = await parseBody(c, answerQuestionsSchema);
  await chatsService.answerQuestions(
    id,
    { taskId, answers: payload.answers ?? null },
    getAgentRuntime(),
    c.get("viewer"),
  );
  return reply(c, payload.answers ? { answered: true } : { dismissed: true });
});

router.on(E.pin, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, pinBotSchema);
  return reply(c, await botsService.setPinned(id, payload.pinned));
});

router.on(E.setDefault, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, defaultBotSchema);
  return reply(c, await botsService.setDefault(id, payload.isDefault));
});

router.on(E.everyBotTools, async (c) => {
  return reply(c, await toolPermissions.ownerToolPermissions());
});

router.on(E.forgetEveryBotTool, "signedIn", async (c) => {
  const tool = parseStringParam(c.req.param("tool"), "tool");
  return reply(c, await toolPermissions.forget(tool, getAgentRuntime()));
});

router.on(E.setYolo, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, yoloSchema);
  return reply(c, await chatsService.setYolo(id, payload.on, c.get("viewer").userId));
});

router.on(E.read, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await botsService.markRead(id, c.get("viewer")));
});

export default router.hono;
