import { eq } from "drizzle-orm";
import { afterAll, afterEach, expect, it } from "vite-plus/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context } from "@earendil-works/pi-ai";
import {
  openTestRuntime,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
} from "../../../../packages/agent/src/testing";
import { createMemoryCapability, type MemoryStore } from "../../../../packages/agent/src/index";
import {
  createMemoryStore,
  memoryStore,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.store";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import type { ChatMessage } from "../../../../packages/agent/src/types";
import { bots, db, memories } from "../../../../apps/web/src/server/db";
import { resetAppTables, until } from "../../fixtures";

let agentDir: string | null = null;
afterEach(async () => {
  await resetAppTables();
});
afterAll(async () => {
  if (agentDir) await rm(agentDir, { recursive: true, force: true });
});

function systemSections(context: Context): Record<string, string> {
  const effective: Record<string, string> = {};
  for (const message of context.messages) {
    if (message.role !== "system") continue;
    const sections = (message as { sections?: Record<string, string | null> }).sections ?? {};
    for (const [key, value] of Object.entries(sections)) {
      if (value === null) delete effective[key];
      else effective[key] = value;
    }
  }
  return effective;
}

it(
  "memory_write saves without asking, injects USER.md into a fresh chat, and memory_delete removes it",
  { timeout: 20_000 },
  async () => {
    const content = "- Prefers TypeScript, never JavaScript.";
    let rt: AgentRuntime | undefined;
    const store = createMemoryStore();
    const capability = createMemoryCapability(store);
    expect(capability.tools.map((t) => t.name)).toEqual([
      "memory_read",
      "memory_write",
      "memory_search",
      "memory_delete",
    ]);
    rt = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [capability],
      respondWith: (context) => {
        const last = context.messages.at(-1);
        if (last?.role === "toolResult") return fauxAssistantMessage([fauxText("Done.")]);
        if (JSON.stringify(last).includes("Save my preference")) {
          return {
            ...fauxAssistantMessage([fauxToolCall("memory_write", { path: "USER.md", content })]),
            stopReason: "toolUse",
          };
        }
        if (JSON.stringify(last).includes("Clear my profile")) {
          return {
            ...fauxAssistantMessage([fauxToolCall("memory_delete", { path: "USER.md" })]),
            stopReason: "toolUse",
          };
        }
        return fauxAssistantMessage([fauxText(systemSections(context).memory ?? "No memories.")]);
      },
    });
    try {
      const config = {
        modelId: "test-model",
        systemPrompt: "",
        capabilities: { enabled: ["memory"], permissions: {} },
      };
      const conv = await rt.createConversation(config);
      const [bot] = await db
        .insert(bots)
        .values({ name: "Memo", modelId: "test-model", conversationId: String(conv) })
        .returning();

      const messages = new Map<string, ChatMessage>();
      const watch = async (id: number) => {
        messages.clear();
        return rt!.watchChat(id, (events) => {
          for (const event of events) {
            if (event.type === "snapshot") {
              messages.clear();
              for (const message of event.state.messages) messages.set(message.id, message);
            } else if (event.type === "upsert") {
              messages.set(event.message.id, event.message);
            }
          }
        });
      };

      const first = await watch(conv);
      await rt.submit(conv, { requestId: "save", text: "Save my preference" });
      await until(
        () =>
          [...messages.values()].find(
            (m) => m.role === "assistant" && m.text.length > 0 && m.status === "done",
          ),
        "memory_write turn settled",
      );
      await first.stop();

      const fresh = await rt.createConversation(config);
      await db
        .update(bots)
        .set({ conversationId: String(fresh) })
        .where(eq(bots.id, bot!.id));
      const next = await watch(fresh);
      await rt.submit(fresh, { requestId: "recall", text: "What do you know?" });
      const recall = await until(
        () => [...messages.values()].find((m) => m.role === "assistant" && m.status === "done"),
        "fresh chat received USER.md",
      );
      expect(recall.text).toContain("USER.md");
      expect(recall.text).toContain(content);

      await rt.submit(fresh, { requestId: "del", text: "Clear my profile" });
      const delCall = await until(
        () =>
          [...messages.values()]
            .flatMap((m) => m.toolCalls ?? [])
            .find((tool) => tool.name === "memory_delete" && tool.status === "awaiting_approval"),
        "memory_delete asked for approval",
      );
      await rt.decideApproval(fresh, delCall.taskId!, "approved");
      await until(
        () =>
          [...messages.values()]
            .flatMap((m) => m.toolCalls ?? [])
            .find((tool) => tool.name === "memory_delete" && tool.status === "done"),
        "memory_delete settled",
      );
      await next.stop();

      const after = await rt.createConversation(config);
      await db
        .update(bots)
        .set({ conversationId: String(after) })
        .where(eq(bots.id, bot!.id));
      const lastWatch = await watch(after);
      await rt.submit(after, { requestId: "check", text: "Anything left?" });
      const post = await until(
        () => [...messages.values()].find((m) => m.role === "assistant" && m.status === "done"),
        "post-delete chat settled",
      );
      expect(post.text).toBe("No memories.");
      await lastWatch.stop();
    } finally {
      await rt.close();
    }
  },
);

it(
  "memory section migrates active legacy rows, skips expired/deleted, and respects memoryEnabled",
  { timeout: 15_000 },
  async () => {
    agentDir = await mkdtemp(join(tmpdir(), "ta-mem-section-"));
    let seenMemory: string | undefined;
    const rt = await openTestRuntime({
      storePath: join(agentDir, "agent.db"),
      capabilities: [createMemoryCapability(memoryStore as MemoryStore)],
      respondWith: (context) => {
        seenMemory = systemSections(context).memory;
        return fauxAssistantMessage([fauxText("ok")]);
      },
    });
    try {
      const config = {
        modelId: "test-model",
        systemPrompt: "",
        capabilities: { enabled: ["memory"], permissions: {} },
      };
      const conversationId = await rt.createConversation(config);
      const [bot] = await db
        .insert(bots)
        .values({ name: "Legacy", modelId: "test-model", conversationId: String(conversationId) })
        .returning();
      await db.insert(memories).values([
        { botId: bot!.id, text: "Prefers pnpm over npm", category: "preference", status: "active" },
        { botId: bot!.id, text: "Deleted fact", category: "fact", status: "deleted" },
        {
          botId: bot!.id,
          text: "Expired fact",
          category: "fact",
          status: "active",
          until: new Date("2020-01-01T00:00:00.000Z"),
        },
      ]);

      await rt.submit(conversationId, { requestId: "r1", text: "hi" });
      await until(
        async () =>
          (await rt.readChat(conversationId)).messages.some(
            (m) => m.role === "assistant" && m.status === "done",
          ),
        "turn done",
      );
      expect(seenMemory).toContain("Prefers pnpm over npm");
      expect(seenMemory).not.toContain("Deleted fact");
      expect(seenMemory).not.toContain("Expired fact");

      await db.update(bots).set({ memoryEnabled: false }).where(eq(bots.id, bot!.id));
      const chatOff = await rt.createConversation(config);
      await db
        .update(bots)
        .set({ conversationId: String(chatOff) })
        .where(eq(bots.id, bot!.id));
      await rt.submit(chatOff, { requestId: "r2", text: "hi again" });
      await until(
        async () =>
          (await rt.readChat(chatOff)).messages.some(
            (m) => m.role === "assistant" && m.status === "done",
          ),
        "off turn done",
      );
      expect(seenMemory).toBeUndefined();
    } finally {
      await rt.close();
    }
  },
);
