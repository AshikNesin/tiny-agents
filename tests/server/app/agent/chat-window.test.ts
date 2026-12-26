import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  createRegistry,
  Harness,
  type ConversationId,
  type EntryDraft,
  type EntryRecord,
} from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { deriveChat, CHAT_WINDOW, windowChat } from "../../../../packages/agent/src/transcript";
import { openTestRuntime } from "../../../../packages/agent/src/testing";

function userEntry(id: number, text: string, peer?: { kind: string; name: string }): EntryDraft {
  const at = id * 1_000;
  return {
    kind: peer === undefined ? "pi.user" : "chat.user",
    ...(peer === undefined ? {} : { data: { requestId: `r${id}`, sentAt: at, peer } }),
    model: [{ role: "user", content: text, timestamp: at }],
  };
}

function assistantEntry(id: number, text: string): EntryDraft {
  const at = id * 1_000;
  return {
    kind: "pi.assistant",
    model: [
      {
        role: "assistant",
        content: [{ type: "text", text }],
        api: "faux",
        provider: "faux",
        model: "test-model",
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: "stop",
        timestamp: at,
      },
    ],
  };
}

function toolCallEntry(id: number, callId: string): EntryDraft {
  const at = id * 1_000;
  return {
    kind: "pi.assistant",
    model: [
      {
        role: "assistant",
        content: [{ type: "toolCall", id: callId, name: "read_file", arguments: { path: "a" } }],
        api: "faux",
        provider: "faux",
        model: "test-model",
        usage: {
          input: 0,
          output: 0,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 0,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
        },
        stopReason: "toolUse",
        timestamp: at,
      },
    ],
  };
}

function toolResultEntry(id: number, callId: string, text: string): EntryDraft {
  const at = id * 1_000;
  return {
    kind: "pi.tool-result",
    model: [
      {
        role: "toolResult",
        toolCallId: callId,
        toolName: "read_file",
        content: [{ type: "text", text }],
        isError: false,
        timestamp: at,
      },
    ],
  };
}

async function seedHistory(storePath: string, entries: readonly EntryDraft[]): Promise<number> {
  const storage = await openNodeSqliteStorage(storePath);
  const harness = await Harness.open(
    storage,
    { models: createModels(), registry: createRegistry() },
    ctx,
  );
  try {
    const conversation = await harness.createConversation(
      { ownership: { kind: "ownerless" }, agent: {} as never },
      ctx,
    );
    for (let i = 0; i < entries.length; i += 200) {
      const chunk = entries.slice(i, i + 200);
      await harness.commit(async (tx) => {
        for (const entry of chunk) await tx.appendEntry(conversation.id, entry);
      }, ctx);
    }
    return Number(conversation.id);
  } finally {
    await harness.close(ctx);
  }
}

function history(): EntryDraft[] {
  const entries: EntryDraft[] = [];
  let id = 1;
  const add = (draft: EntryDraft): number => {
    entries.push(draft);
    return id++;
  };
  add(userEntry(id, "opening question"));
  add(assistantEntry(id, "opening answer"));
  for (let turn = 0; turn < 180; turn++) {
    add(userEntry(id, `owner turn ${turn}`));
    add(assistantEntry(id, `owner answer ${turn}`));
  }
  const oldHead = add(userEntry(id, "compacted question"));
  add(assistantEntry(id, "compacted answer"));
  add({ kind: "pi.compaction", head: oldHead as never });
  for (let turn = 0; turn < 70; turn++) {
    add(userEntry(id, `reply from another bot ${turn}`, { kind: "reply", name: "Helper" }));
    add(assistantEntry(id, `quiet answer ${turn}`));
  }
  add({ kind: "pi.compaction", head: oldHead as never });
  const recentHead = add(userEntry(id, "retained question"));
  add(assistantEntry(id, "retained answer"));
  add({ kind: "pi.compaction", head: recentHead as never });
  add(userEntry(id, "tool question"));
  const callId = "call-window";
  add(toolCallEntry(id, callId));
  add(toolResultEntry(id, callId, "tool output"));
  add(assistantEntry(id, "final tool answer"));
  add({ kind: "pi.reset", head: "self", data: { at: 1_700_000_000_000 } });
  for (let turn = 0; turn < 20; turn++) {
    add(userEntry(id, `fresh turn ${turn}`));
    add(assistantEntry(id, `fresh answer ${turn}`));
  }
  add({ kind: "pi.compaction", head: 1 as never });
  return entries;
}

describe("chat window reads", () => {
  it("derives a huge transcript in linear time", { timeout: 10_000 }, () => {
    const entries: EntryRecord[] = [];
    for (let turn = 0; turn < 30_000; turn++) {
      const id = turn * 2 + 1;
      entries.push({
        ...userEntry(id, `question ${turn}`),
        id: id as never,
        conversationId: 1 as ConversationId,
      } as EntryRecord);
      entries.push({
        ...assistantEntry(id + 1, `answer ${turn}`),
        id: (id + 1) as never,
        conversationId: 1 as ConversationId,
      } as EntryRecord);
    }
    const started = performance.now();
    const messages = deriveChat({ entries, busy: false, unanswered: new Map() });
    const elapsed = performance.now() - started;
    expect(messages).toHaveLength(60_000);
    expect(messages[0]).toMatchObject({ role: "user", text: "question 0" });
    expect(messages.at(-1)).toMatchObject({ role: "assistant", text: "answer 29999" });
    expect(elapsed).toBeLessThan(4_000);
  });

  it("gives a windowed watch the same newest messages as a full read", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tiny-agents-window-"));
    const storePath = join(directory, "agent.db");
    try {
      const ref = await seedHistory(storePath, history());
      const runtime = await openTestRuntime({ storePath });
      try {
        const full = await runtime.readChat(ref);
        const expected = windowChat(full, CHAT_WINDOW);
        expect(expected?.hasMore).toBe(true);
        expect(expected?.messages).toHaveLength(CHAT_WINDOW);
        const subscription = await runtime.watchChat(ref, () => undefined, {
          window: CHAT_WINDOW,
        });
        try {
          expect(subscription.initial).toEqual(expected);
        } finally {
          await subscription.stop();
        }
      } finally {
        await runtime.close();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
