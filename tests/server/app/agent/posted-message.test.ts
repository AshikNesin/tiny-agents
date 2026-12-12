import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { until } from "../../fixtures/until";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxText,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import { finishedReplyTo } from "../../../../packages/agent/src/replies";

const runtimes: AgentRuntime[] = [];
const directories: string[] = [];

afterEach(async () => {
  await Promise.allSettled(runtimes.splice(0).map((runtime) => runtime.close()));
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

function contextText(context: PiContext): string {
  return context.messages
    .map((message) =>
      typeof message.content === "string"
        ? message.content
        : message.content
            .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
            .join(""),
    )
    .join("\n");
}

async function open() {
  const directory = await mkdtemp(join(tmpdir(), "tiny-agents-post-"));
  directories.push(directory);
  const seen: string[] = [];
  const runtime = await openTestRuntime({
    storePath: join(directory, "agent.db"),
    respondWith: (context) => {
      seen.push(contextText(context));
      return fauxAssistantMessage([fauxText("ok")]);
    },
  });
  runtimes.push(runtime);
  const ref = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "Be brief.",
    capabilities: { enabled: [], permissions: {} },
  });
  return { runtime, ref, seen };
}

describe("posting a message into a conversation", () => {
  it("shows it as a bot message without calling the model, once per request id", async () => {
    const { runtime, ref, seen } = await open();
    const input = {
      requestId: "routine:r1:2026-12-12T03:30:00.000Z",
      text: "**Digest**\n\nThree new emails.",
      context: 'Your routine "Digest" sent the owner this message:\n\nThree new emails.',
    };

    await runtime.post(ref, input);
    await runtime.post(ref, input);

    const state = await runtime.readChat(ref);
    expect(state.messages).toEqual([
      expect.objectContaining({
        role: "assistant",
        text: "**Digest**\n\nThree new emails.",
        posted: true,
        status: "done",
      }),
    ]);
    expect(state.busy).toBe(false);
    expect(seen).toEqual([]);
  });

  it("puts the message in what the model sees on the owner's next turn", async () => {
    const { runtime, ref, seen } = await open();
    await runtime.post(ref, {
      requestId: "routine:r1:slot",
      text: "**Digest**\n\nThree new emails.",
      context: 'Your routine "Digest" sent the owner this message:\n\nThree new emails.',
    });

    await runtime.submit(ref, { requestId: "owner-1", text: "which ones?" });
    const state = await until(async () => {
      const chat = await runtime.readChat(ref);
      return !chat.busy && chat.messages.at(-1)?.text === "ok" ? chat : undefined;
    }, "the owner's reply");

    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('Your routine "Digest" sent the owner this message');
    expect(seen[0]).toContain("which ones?");
    expect(finishedReplyTo(state, "owner-1")).toMatchObject({
      status: "answered",
      reply: { text: "ok" },
    });
  });
});
