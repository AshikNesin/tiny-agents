import { afterEach, describe, expect, it } from "vite-plus/test";
import type { ChatMessage, ChatState } from "../../../../packages/agent/src/index";
import { createChatLogSync } from "../../../../apps/web/src/core-plugins/past-chats/server/past-chats.sync";
import { pastChatsPlugin } from "../../../../apps/web/src/core-plugins/past-chats/plugin";
import {
  searchChatLog,
  syncConversation,
} from "../../../../apps/web/src/core-plugins/past-chats/server/past-chats.log";
import { botChats, db } from "../../../../apps/web/src/server/db";
import { resetAppTables, seedBot } from "../../fixtures";
import { until } from "../../fixtures/until";

afterEach(resetAppTables);

const AT = Date.UTC(2026, 10, 2, 9);

function said(id: number, role: "user" | "assistant", text: string): ChatMessage {
  return { id: `e${id}`, role, text, status: "done", createdAt: AT + id };
}

function chats(byConversation: Record<string, ChatMessage[]>) {
  const read: number[] = [];
  return {
    read,
    async readChat(ref: number): Promise<ChatState> {
      read.push(ref);
      const messages = byConversation[String(ref)];
      if (!messages) throw new Error(`no conversation ${ref}`);
      return { messages, busy: false, queued: [] };
    },
  };
}

async function pastChat(botId: string, conversationId: string) {
  await db.insert(botChats).values({
    botId,
    conversationId,
    title: "Earlier",
    startedAt: new Date(AT),
    endedAt: new Date(AT),
  });
}

describe("chat log catch-up at boot", () => {
  it("copies each bot's current chat and the past chats that were never copied", async () => {
    const bot = await seedBot();
    await pastChat(bot.id, "9101");
    await pastChat(bot.id, "9102");
    syncConversation(bot.id, "9102", [said(1, "user", "already copied heron")]);
    const runtime = chats({
      [bot.conversationId]: [said(2, "user", "current chat mentions osprey")],
      "9101": [said(3, "user", "past chat mentions kestrel")],
    });

    expect(await createChatLogSync(runtime).catchUp()).toEqual({
      conversations: 2,
      inserted: 2,
      pruned: 0,
    });
    expect(runtime.read.sort()).toEqual([Number(bot.conversationId), 9101].sort());
    expect(searchChatLog(bot.id, { query: "osprey" })).toHaveLength(1);
    expect(searchChatLog(bot.id, { query: "kestrel" })).toHaveLength(1);
  });

  it("skips bots with memory off and carries on past a chat it cannot read", async () => {
    const off = await seedBot({ memoryEnabled: false });
    const broken = await seedBot();
    const fine = await seedBot();
    const runtime = chats({
      [off.conversationId]: [said(1, "user", "secret heron")],
      [fine.conversationId]: [said(2, "user", "visible osprey")],
    });

    expect(await createChatLogSync(runtime).catchUp()).toEqual({
      conversations: 1,
      inserted: 1,
      pruned: 0,
    });
    expect(runtime.read).not.toContain(Number(off.conversationId));
    expect(runtime.read).toContain(Number(broken.conversationId));
    expect(searchChatLog(fine.id, { query: "osprey" })).toHaveLength(1);
  });
});

describe("past-chats plugin", () => {
  function start(runtime: Pick<ReturnType<typeof chats>, "readChat">) {
    return pastChatsPlugin.start!({
      runtime: runtime as never,
      sideCaller: undefined,
      channel: {
        send: async () => ({ conversationId: 0 }),
        post: async () => ({ conversationId: 0 }),
        startUnattended: async () => ({ conversationId: 0 }),
      },
    })!;
  }
  const ended = (started: ReturnType<typeof start>, conversationId: string) =>
    started.on!["turn.ended"]!({
      conversationId: Number(conversationId),
      chat: async () => ({ messages: [], busy: false, queued: [] }),
    });

  it("copies a chat's messages when its turn ends, unless memory is off", async () => {
    const on = await seedBot();
    const off = await seedBot({ memoryEnabled: false });
    const source: Record<string, ChatMessage[]> = {
      [on.conversationId]: [],
      [off.conversationId]: [],
    };
    const started = start(chats(source));

    source[on.conversationId] = [said(1, "user", "remember the heron")];
    source[off.conversationId] = [said(2, "user", "remember the osprey")];
    await ended(started, on.conversationId);
    await ended(started, off.conversationId);
    await started.stop!();

    expect(searchChatLog(on.id, { query: "heron" })).toHaveLength(1);
    expect(searchChatLog(off.id, { query: "osprey" })).toEqual([]);
  });

  it("keeps a turn's newer messages when the boot catch-up read the chat earlier", async () => {
    const bot = await seedBot();
    const first = said(1, "user", "first message about herons");
    const second = said(2, "user", "second message about ospreys");
    let messages = [first];
    let reads = 0;
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const started = start({
      async readChat() {
        const snapshot = messages;
        if (reads++ === 0) await held;
        return { messages: snapshot, busy: false, queued: [] };
      },
    });
    await until(() => reads === 1, "the catch-up to start reading");
    messages = [first, second];
    const turn = ended(started, bot.conversationId);
    release();
    await turn;
    await started.stop!();

    expect(reads).toBe(2);
    expect(searchChatLog(bot.id, { query: "ospreys" })).toHaveLength(1);
    expect(searchChatLog(bot.id, { query: "herons" })).toHaveLength(1);
  });
});
