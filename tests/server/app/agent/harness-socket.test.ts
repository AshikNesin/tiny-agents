import { afterEach, describe, expect, it } from "vite-plus/test";
import type { HarnessPlugin } from "../../../../packages/agent/src/engine";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import { openTestRuntime } from "../../../../packages/agent/src/testing";
import type { ChatMessage, ConversationRef } from "../../../../packages/agent/src/types";
import { engineModelConfig } from "./engine-harness";

const PLAN_MODEL = "claude-sonnet";
const opened: AgentRuntime[] = [];
afterEach(async () => {
  for (const runtime of opened.splice(0)) await runtime.close();
});

function scriptedHarness(): HarnessPlugin {
  return {
    kind: "claude-code",
    open() {
      const chats = new Map<ConversationRef, ChatMessage[]>();
      return {
        kind: "claude-code",
        start: async () => {},
        compile: (config, route) => ({ standIn: route, config: { system: config.systemPrompt } }),
        configure: async (ref, compiled) => {
          if (compiled.engine?.kind === "claude-code") chats.set(ref, chats.get(ref) ?? []);
          else chats.delete(ref);
        },
        runs: (ref) => chats.has(ref),
        submit: async (ref, input) => {
          const at = Date.now();
          chats.get(ref)?.push(
            {
              id: `u-${input.requestId}`,
              role: "user",
              text: input.text,
              status: "done",
              createdAt: at,
              requestId: input.requestId,
            },
            {
              id: `a-${input.requestId}`,
              role: "assistant",
              text: `Scripted: ${input.text}`,
              status: "done",
              createdAt: at,
            },
          );
          return "accepted";
        },
        abort: async () => {},
        withdraw: async () => "not_found",
        read: async (ref) => ({ messages: [...(chats.get(ref) ?? [])], busy: false, queued: [] }),
        watch: async (ref) => ({
          initial: { messages: [...(chats.get(ref) ?? [])], busy: false, queued: [] },
          stop: async () => {},
        }),
        userMessages: async () => [],
        busy: () => false,
        close: async () => {},
      };
    },
  };
}

async function open(harnesses: HarnessPlugin[]) {
  const runtime = await openTestRuntime({
    storePath: ":memory:",
    modelConfig: engineModelConfig(),
    harnesses,
  });
  opened.push(runtime);
  return runtime;
}

describe("the harness socket", () => {
  it("leaves a Claude plan model unavailable while no harness runs it", async () => {
    const runtime = await open([]);

    expect(runtime.catalog.get(PLAN_MODEL)).toMatchObject({
      available: false,
      unavailableReason: "no_harness",
    });
    await expect(
      runtime.createConversation({ modelId: PLAN_MODEL, systemPrompt: "" }),
    ).rejects.toThrow(PLAN_MODEL);
  });

  it("runs a model's conversations on whichever harness plugin claims its engine", async () => {
    const runtime = await open([scriptedHarness()]);
    const ref = await runtime.createConversation({
      modelId: PLAN_MODEL,
      systemPrompt: "Be brief.",
    });

    await runtime.submit(ref, { requestId: "socket-1", text: "hello" });

    const chat = await runtime.readChat(ref);
    expect(chat.messages.map((message) => message.text)).toEqual(["hello", "Scripted: hello"]);
  });

  it("refuses two harnesses for the same engine", async () => {
    await expect(open([scriptedHarness(), scriptedHarness()])).rejects.toThrow(
      'Two harnesses run "claude-code" models. Install one harness per kind.',
    );
  });
});
