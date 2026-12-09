import { crc32, deflateSync } from "node:zlib";
import { Type } from "typebox";
import { describe, expect, it } from "vite-plus/test";
import { until } from "../../fixtures/until";
import { finishedReplyTo } from "../../../../packages/agent/src/replies";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import type { Context as PiContext } from "@earendil-works/pi-ai";

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(width: number, height: number): string {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0x80);
  row[0] = 0;
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}

const SHOT = png(4, 4);

const toolkit = defineToolkit({
  id: "shots",
  name: "Shots",
  description: "Screenshots",
  tools: [
    tool({
      name: "snap",
      label: "Captured the screen",
      askLabel: "capture the screen",
      summary: "Screenshot",
      description: "Capture the screen",
      policy: { readOnly: true },
      parameters: Type.Object({}),
      replay: "safe",
      execute: async () => ({
        output: [
          { type: "text", text: "Screenshot captured as an attachment." },
          { type: "image", data: SHOT, mimeType: "image/png" },
        ],
      }),
    }),
    tool({
      name: "look",
      label: "Read the page",
      askLabel: "read the page",
      summary: "Read",
      description: "Read the page",
      policy: { readOnly: true },
      parameters: Type.Object({}),
      replay: "safe",
      execute: async () => ({ output: [{ type: "text", text: "a page" }] }),
    }),
  ],
});

function respond(context: PiContext) {
  const results = context.messages.filter((m) => m.role === "toolResult").length;
  if (results === 0) {
    return { ...fauxAssistantMessage(fauxToolCall("snap", {})), stopReason: "toolUse" as const };
  }
  if (results === 1) {
    return { ...fauxAssistantMessage(fauxToolCall("look", {})), stopReason: "toolUse" as const };
  }
  return fauxAssistantMessage(fauxText("done"));
}

describe("a tool's screenshot in the chat", () => {
  it("marks the call that returned an image and serves that image by the call's id", async () => {
    const runtime = await openTestRuntime({
      storePath: ":memory:",
      capabilities: [toolkit],
      respondWith: respond,
    });
    try {
      const ref = await runtime.createConversation({
        modelId: TEST_MODEL,
        systemPrompt: "",
        capabilities: { enabled: ["shots"], permissions: {} },
      });
      await runtime.submit(ref, { requestId: "one", text: "look at the screen" });
      await until(async () => {
        const found = finishedReplyTo(await runtime.readChat(ref), "one");
        return found.status === "answered" ? found : undefined;
      }, "the reply");

      const calls = (await runtime.readChat(ref)).messages.flatMap((m) => m.toolCalls ?? []);
      const snap = calls.find((call) => call.name === "snap")!;
      const look = calls.find((call) => call.name === "look")!;
      expect(snap.image).toBe(true);
      expect(look.image).toBeUndefined();

      expect(await runtime.toolImage(ref, snap.id)).toEqual({ data: SHOT, mimeType: "image/png" });
      expect(await runtime.toolImage(ref, look.id)).toBeUndefined();
      expect(await runtime.toolImage(ref, "no-such-call")).toBeUndefined();
    } finally {
      await runtime.close();
    }
  });
});
