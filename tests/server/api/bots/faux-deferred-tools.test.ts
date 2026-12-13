import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  closeAgentRuntime,
  openAgentRuntime,
} from "../../../../apps/web/src/server/api/bots/bots.runtime";
import { TEST_MODEL } from "../../../../packages/agent/src/testing";
import { resetAppTables, seedBot, until } from "../../fixtures";

afterEach(async () => {
  await closeAgentRuntime();
  await resetAppTables();
});

async function fauxWith(toolkit: string) {
  const runtime = await openAgentRuntime({ storePath: ":memory:", env: {}, models: "scripted" });
  const ref = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "Base prompt.",
    capabilities: { enabled: [toolkit, "tools"], permissions: {} },
  });
  await seedBot({ conversationId: String(ref) });
  return async (text: string) => {
    await runtime.submit(ref, { requestId: text, text });
    return until(async () => {
      const state = await runtime.readChat(ref);
      const calls = state.messages.flatMap((message) => message.toolCalls ?? []);
      const asking = calls.some((call) => call.status === "awaiting_approval");
      return asking || !state.busy ? calls : undefined;
    }, `the tool calls for ${text}`);
  };
}

describe("the faux model's commands for cataloged tools", () => {
  it("/improve invokes update_instructions via call_tool and asks the owner to approve it", async () => {
    const turn = await fauxWith("self-improve");

    const calls = await turn("/improve");

    expect(calls.some((call) => call.name === "call_tool")).toBe(true);
    expect(calls.some((call) => call.status === "awaiting_approval")).toBe(true);
  });

  it("/newbot invokes create_bot via call_tool and asks the owner to approve it", async () => {
    const turn = await fauxWith("bot-builder");

    const calls = await turn("/newbot Helper");

    expect(calls.some((call) => call.name === "call_tool")).toBe(true);
    expect(calls.some((call) => call.status === "awaiting_approval")).toBe(true);
  });

  it("/artifact saves the page through call_tool", async () => {
    const turn = await fauxWith("artifacts");

    const calls = await turn("/artifact markdown");

    expect(calls.map((call) => [call.name, call.status])).toEqual([["call_tool", "done"]]);
  });

  it("/recall searches past chats through call_tool", async () => {
    const turn = await fauxWith("past-chats");

    const calls = await turn("/recall the trip");

    expect(calls.map((call) => [call.name, call.status])).toEqual([["call_tool", "done"]]);
  });
});
