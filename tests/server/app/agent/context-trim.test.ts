import { describe, expect, it } from "vite-plus/test";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { defineExtension, defineTool } from "@earendil-works/pi-durable";
import type { ImageContent, Message } from "@earendil-works/pi-ai";
import { until } from "../../fixtures/until";
import { imageSize, trimOldImages } from "../../../../packages/agent/src/context-trim";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";

const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const screenshot = defineExtension({
  name: "screens",
  tools: [
    defineTool({
      name: "screenshot",
      description: "Take a screenshot",
      parameters: Type.Object({}),
      replay: "safe",
      execute: async () => ({
        output: [
          { type: "text", text: "Screen:" },
          { type: "image", data: PIXEL, mimeType: "image/png" },
        ],
      }),
    }),
  ],
});

const pageReads = defineExtension({
  name: "pages",
  tools: [
    defineTool({
      name: "browser_run",
      description: "Read the page",
      parameters: Type.Object({}),
      replay: "safe",
      execute: async () => ({ output: [{ type: "text", text: `- text: ${"x".repeat(5_000)}` }] }),
    }),
  ],
});

const clicks = defineExtension({
  name: "clicks",
  tools: [
    defineTool({
      name: "browser_run",
      description: "Click",
      parameters: Type.Object({}),
      replay: "safe",
      execute: async () => ({
        output: [
          { type: "text", text: `clicked e3 — https://example.com/\nPage:\n${"x".repeat(5_000)}` },
        ],
      }),
    }),
  ],
});

function counts(context: PiContext) {
  let toolResults = 0;
  let images = 0;
  let userImages = 0;
  for (const message of context.messages) {
    if (message.role === "toolResult") {
      toolResults++;
      images += message.content.filter((block) => block.type === "image").length;
    }
    if (message.role === "user" && typeof message.content !== "string") {
      userImages += message.content.filter((block) => block.type === "image").length;
    }
  }
  return { toolResults, images, userImages };
}

describe("context trim", () => {
  it("keeps every small screenshot, so a desktop run never rewrites what the provider cached", async () => {
    const seen: { toolResults: number; images: number; userImages: number }[] = [];
    const runtime = await openTestRuntime({
      storePath: ":memory:",
      extensions: [screenshot],
      respondWith: (context) => {
        const now = counts(context);
        seen.push(now);
        if (now.toolResults < 14) {
          return {
            ...fauxAssistantMessage(fauxToolCall("screenshot", {})),
            stopReason: "toolUse" as const,
          };
        }
        return fauxAssistantMessage(fauxText("done"));
      },
    });
    try {
      const ref = await runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });
      await runtime.submit(ref, {
        requestId: "shots",
        text: "look around",
        images: [{ data: PIXEL, mimeType: "image/png" }],
      });
      await until(() => seen.length === 15 && !runtime.isBusy(ref), "the run to finish");

      expect(seen.map((s) => s.images)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
      expect(seen.every((s) => s.userImages === 1)).toBe(true);
    } finally {
      await runtime.close();
    }
  });

  it("sends only the newest page reads, dropping old ones five at a time", async () => {
    const seen: number[] = [];
    const runtime = await openTestRuntime({
      storePath: ":memory:",
      extensions: [pageReads],
      respondWith: (context) => {
        const results = context.messages.filter((m) => m.role === "toolResult");
        const full = results.filter((m) =>
          m.content.some((block) => block.type === "text" && block.text.length >= 5_000),
        ).length;
        seen.push(full);
        if (results.length < 9) {
          return {
            ...fauxAssistantMessage(fauxToolCall("browser_run", {})),
            stopReason: "toolUse" as const,
          };
        }
        return fauxAssistantMessage(fauxText("done"));
      },
    });
    try {
      const ref = await runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });
      await runtime.submit(ref, { requestId: "reads", text: "browse" });
      await until(() => seen.length === 10 && !runtime.isBusy(ref), "the run to finish");

      expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 2, 3, 4]);
    } finally {
      await runtime.close();
    }
  });

  it("keeps the first line of an old action's result and drops the page it returned", async () => {
    let last: PiContext | undefined;
    const runtime = await openTestRuntime({
      storePath: ":memory:",
      extensions: [clicks],
      respondWith: (context) => {
        last = context;
        if (context.messages.filter((m) => m.role === "toolResult").length < 7) {
          return {
            ...fauxAssistantMessage(fauxToolCall("browser_run", {})),
            stopReason: "toolUse" as const,
          };
        }
        return fauxAssistantMessage(fauxText("done"));
      },
    });
    try {
      const ref = await runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });
      await runtime.submit(ref, { requestId: "clicks", text: "click around" });
      await until(() => !runtime.isBusy(ref) && last !== undefined, "the run to finish");
      const results = last!.messages.filter((m) => m.role === "toolResult");
      const texts = results.map((m) =>
        m.content.map((block) => (block.type === "text" ? block.text : "")).join("|"),
      );
      expect(texts.slice(0, 5)).toEqual(
        Array(5).fill(
          "clicked e3 — https://example.com/|[Older page read left out to save context; its refs are stale. Read the page again if you need it.]",
        ),
      );
      expect(texts.slice(5).every((t) => t.length > 5_000)).toBe(true);
    } finally {
      await runtime.close();
    }
  });
});

function png(width: number, height: number, padding = 0): ImageContent {
  const bytes = Buffer.alloc(24 + padding);
  bytes.writeUInt32BE(0x89504e47, 0);
  bytes.writeUInt32BE(0x0d0a1a0a, 4);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return { type: "image", data: bytes.toString("base64"), mimeType: "image/png" };
}

function jpeg(width: number, height: number, before = 0): ImageContent {
  const comment = Buffer.alloc(4 + before);
  comment.writeUInt16BE(0xfffe, 0);
  comment.writeUInt16BE(2 + before, 2);
  const frame = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 1, 0x22, 0]);
  frame.writeUInt16BE(height, 5);
  frame.writeUInt16BE(width, 7);
  return {
    type: "image",
    data: Buffer.concat([Buffer.from([0xff, 0xd8]), comment, frame]).toString("base64"),
    mimeType: "image/jpeg",
  };
}

const shot = (image: ImageContent, id: number): Message => ({
  role: "toolResult",
  toolCallId: `call-${id}`,
  toolName: "computer_gui",
  content: [{ type: "text", text: `shot ${id}` }, image],
  isError: false,
  timestamp: id,
});

const shownImages = (messages: readonly Message[]): number[] =>
  messages.flatMap((message, index) =>
    message.role === "toolResult" && message.content.some((block) => block.type === "image")
      ? [index]
      : [],
  );

describe("which screenshots a request keeps", () => {
  it("reads an image's size from its header alone", () => {
    expect(imageSize(png(1280, 800))).toEqual({ width: 1280, height: 800 });
    expect(imageSize(jpeg(1456, 910))).toEqual({ width: 1456, height: 910 });
    expect(imageSize(jpeg(640, 480, 20_000))).toEqual({ width: 640, height: 480 });
    expect(imageSize({ type: "image", data: "R0lGODlhAQABAAAAACw=", mimeType: "image/gif" })).toBe(
      undefined,
    );
  });

  it("keeps 79 small screenshots whole and retires the oldest 40 in one go at the 80th", () => {
    const run = (count: number) =>
      Array.from({ length: count }, (_, id) => shot(jpeg(1280, 800), id));
    const before = run(79);
    expect(trimOldImages(before)).toBe(before);
    expect(shownImages(trimOldImages(run(80)))).toEqual(
      Array.from({ length: 40 }, (_, index) => index + 40),
    );
    expect(shownImages(trimOldImages(run(119)))[0]).toBe(40);
    expect(shownImages(trimOldImages(run(120)))[0]).toBe(80);
  });

  it("counts the owner's images toward the ceiling and never drops them", () => {
    const owner: Message = {
      role: "user",
      content: [{ type: "text", text: "see these" }, png(800, 600), png(800, 600)],
      timestamp: 0,
    };
    const run = [owner, ...Array.from({ length: 78 }, (_, id) => shot(png(1280, 800), id + 1))];
    const trimmed = trimOldImages(run);
    expect(trimmed[0]).toBe(owner);
    expect(shownImages(trimmed)).toEqual(Array.from({ length: 38 }, (_, index) => index + 41));
  });

  it("falls back to the newest few once any image is too large for a many-image request", () => {
    const run = [
      shot(png(2400, 1200), 0),
      ...Array.from({ length: 12 }, (_, id) => shot(png(1280, 800), id + 1)),
    ];
    expect(shownImages(trimOldImages(run))).toEqual([10, 11, 12]);
    const unreadable: ImageContent = { type: "image", data: "AAAA", mimeType: "image/webp" };
    const odd = [shot(unreadable, 0), ...run.slice(1)];
    expect(shownImages(trimOldImages(odd))).toEqual([10, 11, 12]);
  });

  it("retires a batch early when the images together pass 20 MB", () => {
    const megabyte = 1024 * 1024;
    const run = Array.from({ length: 45 }, (_, id) => shot(png(1280, 800, megabyte / 2), id));
    expect(shownImages(trimOldImages(run))).toEqual([40, 41, 42, 43, 44]);
    const light = Array.from({ length: 39 }, (_, id) => shot(png(1280, 800, megabyte / 2), id));
    expect(trimOldImages(light)).toBe(light);
  });
});
