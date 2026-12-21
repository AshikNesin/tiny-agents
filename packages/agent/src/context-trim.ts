import type { ImageContent, Message, TextContent } from "@earendil-works/pi-ai";
import { defineExtension, GenerationTask, hook, type Extension } from "@earendil-works/pi-durable";
import { sanitizeOpenAICompletionsPayload } from "@tiny-agents/models";

const KEEP_IMAGES = 3;
const DROP_STEP = 10;
const ROOMY_KEEP_IMAGES = 40;
const ROOMY_DROP_STEP = 40;
const MANY_IMAGE_SIDE = 2000;
const IMAGE_BYTES = 20 * 1024 * 1024;

const KEEP_PAGE_READS = 2;
const PAGE_READ_STEP = 5;
const PAGE_READ_TOOLS = new Set(["browser_run", "browser_handoff"]);
const LONG_READ_CHARS = 2_000;
const FIRST_LINE_LIMIT = 300;

export const CONTEXT_TRIM = "context-trim";

const DROPPED_NOTE: TextContent = {
  type: "text",
  text: "[Older screenshot left out to save context. Take a new one if you need to see the screen.]",
};

const HEADER_CHARS = 4096;
const WHOLE_HEADER_CHARS = 700_000;

function sizeIn(bytes: Buffer): { width: number; height: number } | "more" | undefined {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  let at = 2;
  while (at + 9 <= bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1];
    const frame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (frame) return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return "more";
}

export function imageSize(image: ImageContent): { width: number; height: number } | undefined {
  for (const chars of [HEADER_CHARS, WHOLE_HEADER_CHARS]) {
    const size = sizeIn(Buffer.from(image.data.slice(0, chars), "base64"));
    if (size !== "more") return size;
  }
  return undefined;
}

const fitsManyImages = (image: ImageContent): boolean => {
  const size = imageSize(image);
  return size !== undefined && size.width <= MANY_IMAGE_SIDE && size.height <= MANY_IMAGE_SIDE;
};

const imageBytes = (image: ImageContent): number => Math.floor((image.data.length * 3) / 4);

export function trimOldImages(messages: readonly Message[]): readonly Message[] {
  const fromTools: ImageContent[] = [];
  let fromOwner = 0;
  let bytes = 0;
  let roomy = true;
  for (const message of messages) {
    if (message.role === "assistant" || typeof message.content === "string") continue;
    for (const block of message.content) {
      if (block.type !== "image") continue;
      bytes += imageBytes(block);
      roomy &&= fitsManyImages(block);
      if (message.role === "toolResult") fromTools.push(block);
      else fromOwner++;
    }
  }
  const keep = roomy ? ROOMY_KEEP_IMAGES - fromOwner : KEEP_IMAGES;
  const step = roomy ? ROOMY_DROP_STEP : DROP_STEP;
  const over = fromTools.length - keep;
  let drop = over < step ? 0 : Math.min(fromTools.length, over - (over % step));
  const dropped = (count: number) =>
    fromTools.slice(0, count).reduce((sum, image) => sum + imageBytes(image), 0);
  while (drop < fromTools.length && bytes - dropped(drop) > IMAGE_BYTES) {
    drop = Math.min(fromTools.length, drop + step);
  }
  if (drop === 0) return messages;
  return messages.map((message) => {
    if (drop === 0 || message.role !== "toolResult") return message;
    if (!message.content.some((block) => block.type === "image")) return message;
    const content: (TextContent | ImageContent)[] = [];
    for (const block of message.content) {
      if (block.type === "image" && drop > 0) {
        drop--;
        content.push(DROPPED_NOTE);
      } else content.push(block);
    }
    return { ...message, content };
  });
}

const READ_DROPPED_NOTE: TextContent = {
  type: "text",
  text: "[Older page read left out to save context; its refs are stale. Read the page again if you need it.]",
};

const isLongPageRead = (message: Message): boolean =>
  message.role === "toolResult" &&
  PAGE_READ_TOOLS.has(message.toolName) &&
  message.content.reduce((n, block) => n + (block.type === "text" ? block.text.length : 0), 0) >=
    LONG_READ_CHARS;

function trimOldPageReads(
  messages: readonly Message[],
  keep: number = KEEP_PAGE_READS,
  step: number = PAGE_READ_STEP,
): readonly Message[] {
  const total = messages.filter(isLongPageRead).length;
  const over = total - keep;
  if (over < step) return messages;
  let drop = over - (over % step);
  return messages.map((message) => {
    if (drop === 0 || message.role !== "toolResult" || !isLongPageRead(message)) return message;
    drop--;
    const text = message.content.find((block): block is TextContent => block.type === "text");
    const first = text?.text.split("\n")[0];
    const kept: TextContent[] =
      first && first.length <= FIRST_LINE_LIMIT ? [{ type: "text", text: first }] : [];
    return { ...message, content: [...kept, READ_DROPPED_NOTE] };
  });
}

export function createContextTrimExtension(): Extension {
  return defineExtension({
    name: CONTEXT_TRIM,
    hooks: [
      hook(GenerationTask, {
        beforeRequest: ({ messages }) => {
          const trimmed = trimOldPageReads(trimOldImages(messages));
          return trimmed === messages ? undefined : { messages: trimmed };
        },
        beforeProviderRequest: ({ model, payload }) => {
          const sanitized = sanitizeOpenAICompletionsPayload(model, payload);
          return sanitized === payload ? undefined : { payload: sanitized };
        },
      }),
    ],
  });
}
