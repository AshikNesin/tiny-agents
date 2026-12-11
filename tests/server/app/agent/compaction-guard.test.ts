import { describe, expect, it } from "vite-plus/test";
import type { Context as PiContext, Message } from "@earendil-works/pi-ai";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { until } from "../../fixtures/until";
import { compactionVerdict } from "../../../../packages/agent/src/compaction-guard";
import { finishedReplyTo } from "../../../../packages/agent/src/replies";
import { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxModelConfig,
  fauxModelRow,
  fauxText,
} from "../../../../packages/agent/src/testing";

const SMALL = "small-window";

const isSummaryRequest = (context: PiContext) =>
  JSON.stringify(context).includes("context summarization assistant");

async function openSmallWindowRuntime(summarize: "works" | "fails", reports: unknown[]) {
  const models = createModels();
  const faux = fauxProvider({
    provider: "faux",
    models: [{ id: SMALL, name: "Small window", contextWindow: 10_000 }],
  });
  const respond = (context: PiContext) =>
    summarize === "fails" && isSummaryRequest(context)
      ? fauxAssistantMessage("", { stopReason: "error", errorMessage: "summarizer is down" })
      : fauxAssistantMessage(fauxText("ok"));
  faux.setResponses(Array.from({ length: 50 }, () => respond));
  models.setProvider(faux.provider);
  return AgentRuntime.open({
    storePath: ":memory:",
    isOwnerTurn: async () => true,
    models,
    modelConfig: fauxModelConfig([fauxModelRow(SMALL, "Small window")]),
    settings: {
      retry: { enabled: false },
      compaction: { reserveTokens: 1_000, keepRecentTokens: 500, backgroundTokens: 0 },
    },
    onReport: (error) => reports.push(error),
  });
}

const bigTurn = (tag: string) => `${tag} ${"lorem ipsum ".repeat(2_500)}`;

type Ref = Awaited<ReturnType<AgentRuntime["createConversation"]>>;

async function say(runtime: AgentRuntime, ref: Ref, id: string): Promise<string> {
  await runtime.submit(ref, { requestId: id, text: bigTurn(id) });
  await until(
    async () => finishedReplyTo(await runtime.readChat(ref), id).status !== "pending",
    `the reply to ${id}`,
  );
  const { messages } = await runtime.readChat(ref);
  const asked = messages.findIndex((m) => m.role === "user" && m.requestId === id);
  if (messages[asked].status === "unanswered") return "unanswered";
  return messages[asked + 1]?.role === "assistant" ? messages[asked + 1].text : "no reply";
}

async function summaries(runtime: AgentRuntime, ref: Ref) {
  return (await runtime.readChat(ref)).messages.filter((m) => m.marker === "compaction").length;
}

const offWarnings = (reports: readonly unknown[]) =>
  reports.filter(
    (error) => error instanceof Error && error.message.startsWith("Automatic summarizing is off"),
  );

describe("compaction guard", () => {
  it("stops summarizing after two summaries leave the chat at 70% of its window", async () => {
    const reports: unknown[] = [];
    const runtime = await openSmallWindowRuntime("works", reports);
    try {
      const ref = await runtime.createConversation({ modelId: SMALL, systemPrompt: "" });
      expect(await say(runtime, ref, "one")).toBe("ok");
      expect(await say(runtime, ref, "two")).toBe("ok");
      expect(await say(runtime, ref, "three")).toBe("ok");
      expect(await summaries(runtime, ref)).toBe(2);

      expect(await say(runtime, ref, "four")).toBe("ok");
      expect(await summaries(runtime, ref)).toBe(2);
      expect(offWarnings(reports)).toHaveLength(1);
    } finally {
      await runtime.close();
    }
  });

  it("answers again once two summaries in a row have failed", async () => {
    const reports: unknown[] = [];
    const runtime = await openSmallWindowRuntime("fails", reports);
    try {
      const ref = await runtime.createConversation({ modelId: SMALL, systemPrompt: "" });
      expect(await say(runtime, ref, "one")).toBe("ok");
      expect(await say(runtime, ref, "two")).toBe("unanswered");
      expect(await say(runtime, ref, "three")).toBe("unanswered");

      expect(await say(runtime, ref, "four")).toBe("ok");
      expect(offWarnings(reports)).toHaveLength(1);
    } finally {
      await runtime.close();
    }
  });
});

let nextId = 1;

function entry(kind: string, model: Message[] = []): EntryRecord {
  const id = nextId++;
  return { id, conversationId: 1, kind, model } as unknown as EntryRecord;
}

const user = (chars: number) =>
  entry("pi.user", [{ role: "user", content: "x".repeat(chars), timestamp: nextId }]);

const reply = (totalTokens: number) =>
  entry("pi.assistant", [
    {
      ...fauxAssistantMessage("ok", { timestamp: nextId }),
      usage: {
        input: totalTokens,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
    },
  ]);

const summary = () => entry("pi.compaction");

describe("compactionVerdict on a 10,000-token budget", () => {
  it("compacts a chat that was never summarized", () => {
    expect(compactionVerdict([user(100), reply(9_500)], 10_000)).toBe("compact");
  });

  it("waits until a request has measured the last summary", () => {
    expect(compactionVerdict([user(100), reply(9_500), summary()], 10_000)).toBe("wait");
  });

  it("waits while the chat grew 1,000 tokens (3,500 chars) since the last summary", () => {
    expect(compactionVerdict([summary(), reply(5_000), user(3_500)], 10_000)).toBe("wait");
  });

  it("compacts once the chat grew 2,000 tokens (7,000 chars) since the last summary", () => {
    expect(compactionVerdict([summary(), reply(5_000), user(7_000)], 10_000)).toBe("compact");
  });

  it("calls two summaries that each left 7,000 tokens or more ineffective", () => {
    expect(
      compactionVerdict(
        [summary(), reply(7_000), user(7_000), summary(), reply(7_500), user(7_000)],
        10_000,
      ),
    ).toBe("ineffective");
  });

  it("keeps compacting when one of the last two summaries worked", () => {
    expect(
      compactionVerdict(
        [summary(), reply(3_000), user(7_000), summary(), reply(7_500), user(7_000)],
        10_000,
      ),
    ).toBe("compact");
  });
});
