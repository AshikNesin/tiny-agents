import type { Context as PiContext } from "@earendil-works/pi-ai";
import { until } from "../../fixtures/until";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { fauxAssistantMessage, fauxText } from "../../../../packages/agent/src/testing";
import { MessageRefusedError, type AgentHooks } from "../../../../packages/agent/src/agent-hooks";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import { contentText, mailCapability, openEngine, watch } from "./engine-harness";

const runtimes: AgentRuntime[] = [];
afterEach(async () => {
  await Promise.allSettled(runtimes.splice(0).map((runtime) => runtime.close()));
});

async function setup(hooks: AgentHooks[]) {
  const seen: PiContext[] = [];
  const engine = await openEngine("pi", {
    capabilities: [mailCapability([])],
    hooks: () => hooks,
    respondWith: (context: PiContext) => {
      seen.push(structuredClone(context));
      return fauxAssistantMessage([fauxText("ok")]);
    },
  });
  runtimes.push(engine.runtime);
  const ref = await engine.runtime.createConversation({
    modelId: engine.modelId,
    systemPrompt: "You run my inbox.",
    capabilities: { enabled: ["mail"], permissions: {} },
  });
  const chat = await watch(engine.runtime, ref);
  return { ...engine, ref, chat, seen };
}

const userTexts = (context: PiContext | undefined) =>
  (context?.messages ?? [])
    .filter((message) => message.role === "user")
    .map((message) => contentText(message.content));

describe("Plugin message, context and model hooks", () => {
  it("stores and answers the text a received hook returns", async () => {
    const { ref, chat, send, seen } = await setup([
      { id: "links", received: ({ text }) => ({ text: text.replace("?utm=x", "") }) },
    ]);
    await send(ref, { requestId: "r1", text: "read https://a.dev/?utm=x" });
    await until(() => chat.state()?.messages.some((m) => m.role === "assistant"), "reply");
    expect(userTexts(seen[0])).toEqual(["read https://a.dev/"]);
    expect(chat.state()?.messages.find((m) => m.role === "user")?.text).toBe("read https://a.dev/");
  }, 15_000);

  it("refuses a message a received hook refuses, and stores nothing", async () => {
    const { runtime, ref, send } = await setup([
      { id: "blocklist", received: () => ({ refuse: "This chat is blocked." }) },
    ]);
    const sent = send(ref, { requestId: "r1", text: "hello" });
    await expect(sent).rejects.toBeInstanceOf(MessageRefusedError);
    await expect(sent).rejects.toThrow(
      "The blocklist plugin refused this message: This chat is blocked.",
    );
    expect((await runtime.readChat(ref)).messages).toEqual([]);
  }, 15_000);

  it("adds each plugin's context to the system prompt", async () => {
    const { ref, chat, send, seen } = await setup([
      {
        id: "clock",
        context: ({ conversationId }) => `It is noon in conversation ${conversationId}.`,
      },
      { id: "quiet", context: () => undefined },
    ]);
    await send(ref, { requestId: "r1", text: "hi" });
    await until(() => seen.length > 0 && chat.state()?.busy === false, "reply");
    const system = seen[0]?.messages.find((message) => (message.role as string) === "system");
    expect((system as unknown as { sections: Record<string, string> }).sections).toMatchObject({
      "plugin-hooks": `<plugin-hooks>\nIt is noon in conversation ${ref}.\n</plugin-hooks>`,
    });
  }, 15_000);

  it("sends the model the messages a model hook returns", async () => {
    const { ref, chat, send, seen } = await setup([
      {
        id: "shout",
        beforeModel: ({ messages }) => ({
          messages: messages.map((message) =>
            message.role === "user" ? { ...message, content: "HI" } : message,
          ),
        }),
      },
    ]);
    await send(ref, { requestId: "r1", text: "hi" });
    await until(() => seen.length > 0 && chat.state()?.busy === false, "reply");
    expect(userTexts(seen[0])).toEqual(["HI"]);
    expect(chat.state()?.messages.find((m) => m.role === "user")?.text).toBe("hi");
  }, 15_000);
});
