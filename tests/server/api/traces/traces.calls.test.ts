import { beforeEach, describe, expect, it } from "vite-plus/test";
import { db, llmCalls } from "../../../../apps/web/src/server/db";
import { startLlmCall } from "../../../../apps/web/src/server/api/traces/traces.calls";

const autoReview = { purpose: "Auto-review", provider: "openai", model: "gpt-classifier" };

const usage = {
  input: 300,
  output: 12,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 312,
  cost: { input: 0.0003, output: 0.0001, cacheRead: 0, cacheWrite: 0, total: 0.0004 },
};

describe("startLlmCall: an auto-review classify", () => {
  beforeEach(async () => {
    await db.delete(llmCalls);
  });

  it("saves a finished classify as ok, with its usage", async () => {
    await startLlmCall(autoReview).replied({ stopReason: "stop", usage });
    expect(await db.select().from(llmCalls)).toMatchObject([
      {
        purpose: "Auto-review",
        botId: null,
        modelId: null,
        provider: "openai",
        model: "gpt-classifier",
        inputTokens: 300,
        outputTokens: 12,
        costUsd: 0.0004,
        outcome: "ok",
        error: null,
      },
    ]);
  });

  it("saves a classify that stopped on an error as an error, with its message", async () => {
    await startLlmCall(autoReview).replied({
      stopReason: "error",
      errorMessage: "Classifier quota exceeded",
    });
    expect(await db.select().from(llmCalls)).toMatchObject([
      { purpose: "Auto-review", outcome: "error", error: "Classifier quota exceeded" },
    ]);
  });

  it("saves an aborted classify as aborted", async () => {
    await startLlmCall(autoReview).replied({ stopReason: "aborted", errorMessage: "timed out" });
    expect(await db.select().from(llmCalls)).toMatchObject([
      { purpose: "Auto-review", outcome: "aborted", error: "timed out" },
    ]);
  });

  it("saves a classify that threw as an error, with the thrown message", async () => {
    await startLlmCall(autoReview).threw(new Error("socket hang up"));
    expect(await db.select().from(llmCalls)).toMatchObject([
      { purpose: "Auto-review", outcome: "error", error: "socket hang up", inputTokens: 0 },
    ]);
  });
});
