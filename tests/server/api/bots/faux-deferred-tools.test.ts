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
    capabilities: { enabled: [toolkit, "tool-search"], permissions: {} },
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

describe("the faux model's commands for deferred tools", () => {
  it("/improve loads update_instructions with tool_search, then asks the owner to approve it", async () => {
    const turn = await fauxWith("self-improve");

    const calls = await turn("/improve");

    expect(calls.map((call) => [call.name, call.status])).toEqual([
      ["tool_search", "done"],
      ["update_instructions", "awaiting_approval"],
    ]);
  });

  it("/newbot loads create_bot with tool_search, then asks the owner to approve it", async () => {
    const turn = await fauxWith("bot-builder");

    const calls = await turn("/newbot Helper");

    expect(calls.map((call) => [call.name, call.status])).toEqual([
      ["tool_search", "done"],
      ["create_bot", "awaiting_approval"],
    ]);
  });
});
