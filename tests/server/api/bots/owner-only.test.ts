import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { users } from "@groot/core/database/schema";
import { eq } from "drizzle-orm";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import { createRoutinesToolkit } from "../../../../packages/agent/src/index";
import { isOwnerTurn } from "../../../../apps/web/src/server/api/bots/bots.owner";
import { createRoutineStore } from "../../../../apps/web/src/core-plugins/routines/server/routines.toolkit-store";
import {
  closeAgentRuntime,
  openAgentRuntime,
} from "../../../../apps/web/src/server/api/bots/bots.runtime";
import { botGuests, db, tasks } from "../../../../apps/web/src/server/db";
import { resetAppTables, seedBot, seedRoutineRun, until } from "../../fixtures";

const refused = (tool: string) =>
  `${tool} did not run: only the owner can use it, in their own turn, not in a chat shared ` +
  "with guests, a routine run or another bot's message. Nothing was changed. " +
  "Ask the owner to do it from one of their own chats.";
const REFUSED = refused("list_tasks");

const guestUsers: number[] = [];

afterEach(async () => {
  await closeAgentRuntime();
  await resetAppTables();
  for (const id of guestUsers.splice(0)) await db.delete(users).where(eq(users.id, id));
});

async function tasksChat(): Promise<{ runtime: AgentRuntime; ref: number }> {
  const runtime = await openAgentRuntime({ storePath: ":memory:", env: {}, models: "scripted" });
  const ref = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "",
    capabilities: { enabled: ["tasks"], permissions: { list_tasks: "allow" } },
  });
  await db.insert(tasks).values({ title: "Water plants" });
  return { runtime, ref };
}

async function lastToolCall(
  runtime: AgentRuntime,
  ref: number,
  peer?: { kind: "message"; name: string },
) {
  await runtime.submit(ref, { requestId: randomUUID(), text: "/trace", ...(peer ? { peer } : {}) });
  return until(async () => {
    const state = await runtime.readChat(ref);
    const call = state.messages.flatMap((message) => message.toolCalls ?? []).at(-1);
    return !state.busy && call?.status !== "running" ? call : undefined;
  }, "the tool call");
}

async function shareWithGuest(botId: string): Promise<void> {
  const [guest] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com`, password: "x" })
    .returning();
  guestUsers.push(guest!.id);
  await db.insert(botGuests).values({ botId, userId: guest!.id });
}

describe("an owner-only tool runs only in the owner's own turn", () => {
  it("runs in the owner's own chat", async () => {
    const { runtime, ref } = await tasksChat();
    await seedBot({ conversationId: String(ref) });

    const call = await lastToolCall(runtime, ref);

    expect(call?.name).toBe("list_tasks");
    expect(call?.status).toBe("done");
    expect(call?.output).toContain("Water plants");
  });

  it("is refused in a chat shared with a guest", async () => {
    const { runtime, ref } = await tasksChat();
    const bot = await seedBot({ conversationId: String(ref) });
    await shareWithGuest(bot.id);

    const call = await lastToolCall(runtime, ref);

    expect(call).toMatchObject({ name: "list_tasks", status: "error", output: REFUSED });
  });

  it("is refused when another bot's message started the turn", async () => {
    const { runtime, ref } = await tasksChat();
    await seedBot({ conversationId: String(ref) });

    const call = await lastToolCall(runtime, ref, { kind: "message", name: "Scout" });

    expect(call).toMatchObject({ name: "list_tasks", status: "error", output: REFUSED });
  });

  it("is refused in a routine run", async () => {
    const { runtime, ref } = await tasksChat();
    const bot = await seedBot();
    await seedRoutineRun(
      {
        botId: bot.id,
        name: "Morning brief",
        prompt: "List my tasks.",
        schedule: { kind: "interval", minutes: 60 },
      },
      String(ref),
    );

    const call = await lastToolCall(runtime, ref);

    expect(call).toMatchObject({ name: "list_tasks", status: "error", output: REFUSED });
  });

  it("is refused when a routine run manages routines", async () => {
    let runtime: AgentRuntime | undefined;
    runtime = await openTestRuntime({
      storePath: ":memory:",
      isOwnerTurn: (conversation) => isOwnerTurn(conversation, () => runtime!),
      capabilities: [createRoutinesToolkit(createRoutineStore())],
      respondWith: (context) =>
        context.messages.at(-1)?.role === "toolResult"
          ? fauxAssistantMessage([fauxText("ok")])
          : { ...fauxAssistantMessage([fauxToolCall("list_routines", {})]), stopReason: "toolUse" },
    });
    try {
      const ref = await runtime.createConversation({
        modelId: TEST_MODEL,
        systemPrompt: "",
        capabilities: { enabled: ["routines"], permissions: { list_routines: "allow" } },
      });
      const bot = await seedBot();
      await seedRoutineRun(
        {
          botId: bot.id,
          name: "Morning brief",
          prompt: "Add another routine.",
          schedule: { kind: "interval", minutes: 60 },
        },
        String(ref),
      );

      const call = await lastToolCall(runtime, ref);

      expect(call).toMatchObject({
        name: "list_routines",
        status: "error",
        output: refused("list_routines"),
      });
    } finally {
      await runtime.close();
    }
  });
});
