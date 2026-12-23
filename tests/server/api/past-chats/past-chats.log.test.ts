import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import type { ChatMessage } from "../../../../packages/agent/src/index";
import {
  ftsQuery,
  loggableMessages,
  pruneChatLog,
  searchChatLog,
  syncConversation,
} from "../../../../apps/web/src/core-plugins/past-chats/server/past-chats.log";
import { createPastChatStore } from "../../../../apps/web/src/core-plugins/past-chats/server/past-chats.store";
import { botChats, bots, chatLog, db } from "../../../../apps/web/src/server/db";
import { resetAppTables, seedBot } from "../../fixtures";

afterEach(resetAppTables);

const NOV_2 = Date.UTC(2026, 10, 2, 9);
const NOV_20 = Date.UTC(2026, 10, 20, 9);

function said(
  id: number,
  role: ChatMessage["role"],
  text: string,
  createdAt = NOV_2 + id,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  return { id: `e${id}`, role, text, status: "done", createdAt, ...extra };
}

async function pastChat(botId: string, conversationId: string, title: string) {
  await db.insert(botChats).values({
    botId,
    conversationId,
    title,
    startedAt: new Date(NOV_2),
    endedAt: new Date(NOV_2),
  });
}

const copied = (conversationId: string) =>
  db
    .select({ messageId: chatLog.messageId, role: chatLog.role, text: chatLog.text })
    .from(chatLog)
    .where(eq(chatLog.conversationId, conversationId))
    .orderBy(chatLog.id)
    .all();

describe("loggableMessages", () => {
  it("keeps what the owner and the bot said to each other, and nothing else", () => {
    const kept = loggableMessages([
      said(1, "user", "Which port for staging?"),
      said(2, "assistant", "Use 6543."),
      said(3, "marker", "", 0, { marker: "compaction" }),
      said(4, "user", "A guest asks something", NOV_2 + 4, {
        author: { name: "Guest" } as ChatMessage["author"],
      }),
      said(5, "assistant", "Reply to the guest"),
      said(6, "user", "Ping from another bot", NOV_2 + 6, {
        peer: { kind: "message", name: "Helper" },
      }),
      said(7, "assistant", "Reply to the bot"),
      said(8, "user", "   "),
      said(9, "user", "Try again"),
      said(10, "assistant", "It broke", NOV_2 + 10, { status: "error" }),
      said(11, "assistant", "Half an ans", NOV_2 + 11, { status: "stopped" }),
    ]);
    expect(kept.map((m) => [m.messageId, m.role, m.text])).toEqual([
      ["e1", "user", "Which port for staging?"],
      ["e2", "assistant", "Use 6543."],
      ["e9", "user", "Try again"],
      ["e11", "assistant", "Half an ans"],
    ]);
  });
});

describe("syncConversation", () => {
  it("copies new messages, and copies nothing the second time", async () => {
    const bot = await seedBot();
    const messages = [said(1, "user", "Which port for staging?"), said(2, "assistant", "6543.")];
    expect(syncConversation(bot.id, bot.conversationId, messages)).toEqual({
      inserted: 2,
      deleted: 0,
    });
    expect(syncConversation(bot.id, bot.conversationId, messages)).toEqual({
      inserted: 0,
      deleted: 0,
    });
    expect(copied(bot.conversationId)).toEqual([
      { messageId: "e1", role: "user", text: "Which port for staging?" },
      { messageId: "e2", role: "assistant", text: "6543." },
    ]);
  });

  it("repairs a missed turn on the next sync", async () => {
    const bot = await seedBot();
    const first = [said(1, "user", "one"), said(2, "assistant", "two")];
    const missed = [said(3, "user", "three"), said(4, "assistant", "four")];
    const next = [said(5, "user", "five"), said(6, "assistant", "six")];
    syncConversation(bot.id, bot.conversationId, first);
    expect(syncConversation(bot.id, bot.conversationId, [...first, ...missed, ...next])).toEqual({
      inserted: 4,
      deleted: 0,
    });
    expect(copied(bot.conversationId).map((m) => m.text)).toEqual([
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
    ]);
  });

  it("drops a cut-off reply once the chat no longer shows it", async () => {
    const bot = await seedBot();
    const question = said(1, "user", "Summarise the plan");
    syncConversation(bot.id, bot.conversationId, [
      question,
      said(2, "assistant", "The plan is", NOV_2 + 2, { status: "stopped" }),
    ]);
    expect(
      syncConversation(bot.id, bot.conversationId, [
        question,
        said(3, "assistant", "The plan is to ship on Friday."),
      ]),
    ).toEqual({ inserted: 1, deleted: 1 });
    expect(copied(bot.conversationId).map((m) => m.text)).toEqual([
      "Summarise the plan",
      "The plan is to ship on Friday.",
    ]);
  });
});

describe("ftsQuery", () => {
  it("turns free text into quoted terms and refuses a query with no keyword", () => {
    expect(ftsQuery('What was the "staging" port?')).toBe('"staging" OR "port"');
    expect(ftsQuery("pg-stg-07.internal")).toBe('"pg-stg-07.internal"');
    expect(ftsQuery("what is it?")).toBeNull();
    expect(ftsQuery('" OR *')).toBeNull();
  });
});

describe("searchChatLog", () => {
  it("finds an exact detail in a past chat, with its neighbours, title and date", async () => {
    const bot = await seedBot();
    await pastChat(bot.id, "9001", "Staging setup");
    syncConversation(bot.id, "9001", [
      said(1, "user", "Where does staging live?"),
      said(2, "assistant", "The staging database is pg-stg-07.internal on port 6543."),
      said(3, "user", "Thanks, saving that."),
      said(4, "assistant", "Anything else?"),
    ]);
    expect(searchChatLog(bot.id, { query: "staging database port" })![0]).toEqual({
      chat: "Staging setup",
      date: "2026-11-02",
      lines: [
        { role: "user", text: "Where does staging live?" },
        {
          role: "assistant",
          text: "The staging database is pg-stg-07.internal on port 6543.",
          match: true,
        },
        { role: "user", text: "Thanks, saving that." },
      ],
    });
  });

  it("matches other forms of a word", async () => {
    const bot = await seedBot();
    syncConversation(bot.id, bot.conversationId, [said(1, "user", "We upgraded the runner.")]);
    expect(searchChatLog(bot.id, { query: "upgrade" })).toEqual([
      {
        chat: "This chat",
        date: "2026-11-02",
        lines: [{ role: "user", text: "We upgraded the runner.", match: true }],
      },
    ]);
  });

  it("never returns another bot's chats", async () => {
    const mine = await seedBot();
    const other = await seedBot();
    syncConversation(other.id, other.conversationId, [
      said(1, "user", "The password hint is heron"),
    ]);
    expect(searchChatLog(mine.id, { query: "heron" })).toEqual([]);
    expect(searchChatLog(other.id, { query: "heron" })).toHaveLength(1);
  });

  it("stops returning a past chat once the owner deletes it, and prune removes its text", async () => {
    const bot = await seedBot();
    await pastChat(bot.id, "9002", "Trip");
    syncConversation(bot.id, "9002", [said(1, "user", "Flight lands in Lisbon at noon")]);
    expect(searchChatLog(bot.id, { query: "Lisbon" })).toHaveLength(1);

    await db.delete(botChats).where(eq(botChats.conversationId, "9002"));
    expect(searchChatLog(bot.id, { query: "Lisbon" })).toEqual([]);
    expect(copied("9002")).toHaveLength(1);
    expect(pruneChatLog()).toBe(1);
    expect(copied("9002")).toEqual([]);
  });

  it("keeps a past chat searchable after it becomes the current chat again", async () => {
    const bot = await seedBot();
    await pastChat(bot.id, "9003", "Trip");
    syncConversation(bot.id, "9003", [said(1, "user", "Flight lands in Lisbon at noon")]);
    await db.delete(botChats).where(eq(botChats.conversationId, "9003"));
    await db.update(bots).set({ conversationId: "9003" }).where(eq(bots.id, bot.id));
    expect(pruneChatLog()).toBe(0);
    expect(searchChatLog(bot.id, { query: "Lisbon" })!.map((hit) => hit.chat)).toEqual([
      "This chat",
    ]);
  });

  it("returns a message once when a rewound chat shares it with its parent", async () => {
    const bot = await seedBot();
    await pastChat(bot.id, "9004", "Before rewind");
    const shared = said(1, "user", "Book the heron tour");
    syncConversation(bot.id, "9004", [shared, said(2, "assistant", "Booked.")]);
    syncConversation(bot.id, bot.conversationId, [shared, said(3, "assistant", "Which day?")]);
    expect(searchChatLog(bot.id, { query: "heron" })).toHaveLength(1);
  });

  it("shows a message once when two matches sit next to each other", async () => {
    const bot = await seedBot();
    syncConversation(bot.id, bot.conversationId, [
      said(1, "user", "Summarise the plan"),
      said(2, "assistant", "The plan is to ship on Friday."),
      said(3, "user", "Unrelated question"),
      said(4, "assistant", "Unrelated answer"),
      said(5, "user", "Change the plan to Monday"),
    ]);
    expect(searchChatLog(bot.id, { query: "plan" })!.map((hit) => hit.lines)).toEqual([
      [
        { role: "user", text: "Summarise the plan", match: true },
        { role: "assistant", text: "The plan is to ship on Friday." },
      ],
      [
        { role: "assistant", text: "Unrelated answer" },
        { role: "user", text: "Change the plan to Monday", match: true },
      ],
    ]);
  });

  it("filters by date", async () => {
    const bot = await seedBot();
    syncConversation(bot.id, bot.conversationId, [
      said(1, "user", "Deploy failed with OOM", NOV_2),
      said(2, "user", "Unrelated question", NOV_2 + 1),
      said(3, "user", "Another unrelated question", NOV_20 - 1),
      said(4, "user", "Deploy failed again with OOM", NOV_20),
    ]);
    const store = createPastChatStore();
    const dates = async (input: { since?: string; until?: string }) => {
      const result = await store.search(Number(bot.conversationId), { query: "OOM", ...input });
      return result.status === "found" ? result.hits.map((hit) => hit.date).sort() : result.status;
    };
    expect(await dates({})).toEqual(["2026-11-02", "2026-11-20"]);
    expect(await dates({ since: "2026-11-20" })).toEqual(["2026-11-20"]);
    expect(await dates({ until: "2026-11-02" })).toEqual(["2026-11-02"]);
  });

  it("shortens a very long matching message to the part around the match", async () => {
    const bot = await seedBot();
    const filler = "lorem ipsum dolor sit amet ".repeat(60);
    syncConversation(bot.id, bot.conversationId, [
      said(1, "user", "What is the launch code?"),
      said(2, "assistant", `${filler} the launch code is heron ${filler}`),
    ]);
    const line = searchChatLog(bot.id, { query: "heron" })![0]!.lines[1]!;
    expect(line.text).toContain("the launch code is heron");
    expect(line.text.length).toBeLessThan(800);
  });
});

describe("pastChatStore.search", () => {
  it("refuses when memory is off for the bot, and when the query has no keyword", async () => {
    const off = await seedBot({ memoryEnabled: false });
    const on = await seedBot();
    const store = createPastChatStore();
    expect(await store.search(Number(off.conversationId), { query: "heron" })).toEqual({
      status: "disabled",
    });
    expect(await store.search(Number(on.conversationId), { query: "what is it" })).toEqual({
      status: "vague",
    });
  });
});
