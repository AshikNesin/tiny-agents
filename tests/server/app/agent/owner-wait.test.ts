import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import {
  createRegistry,
  defineDoc,
  defineExtension,
  defineTool,
  Harness,
  MemoryStorage,
} from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { until } from "../../fixtures/until";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
} from "../../../../packages/agent/src/testing";
import {
  isParked,
  parkForOwner,
  settleOwnerWait,
  WaitTracker,
} from "../../../../packages/agent/src/waiting";

const ctx = BACKGROUND_CONTEXT;

const ChoiceDoc = defineDoc<{ status: string; choice: string | null }>({
  kind: "test.choice",
  version: 1,
  scope: "task",
  initial: () => ({ status: "pending", choice: null }),
  checkpointWhen: () => false,
});

class ChoiceNotPendingError extends Error {}

const harnesses: Harness[] = [];
afterEach(async () => {
  await Promise.allSettled(harnesses.splice(0).map((harness) => harness.close(ctx)));
});

async function parkedChoice() {
  const tracker = new WaitTracker();
  const runs: string[] = [];
  const choose = defineTool({
    name: "choose",
    description: "Ask the owner to choose",
    parameters: Type.Object({}),
    execute: async (_args, api, context) => {
      const doc = await parkForOwner(api, tracker, ChoiceDoc, null, context);
      runs.push(isParked(doc) ? "parked" : (doc.choice ?? doc.status));
      if (isParked(doc)) return doc;
      return { output: [{ type: "text", text: `chose ${doc.choice}` }] };
    },
  });
  const extension = defineExtension({ name: "choice", tools: [choose] });
  const models = createModels();
  const faux = fauxProvider({ provider: "faux", models: [{ id: "m", name: "M" }] });
  faux.setResponses(
    Array.from(
      { length: 5 },
      () => (context: PiContext) =>
        context.messages.some((m) => m.role === "toolResult")
          ? fauxAssistantMessage([fauxText("done")])
          : {
              ...fauxAssistantMessage([fauxToolCall("choose", {})]),
              stopReason: "toolUse" as const,
            },
    ),
  );
  models.setProvider(faux.provider);
  const registry = createRegistry();
  registry.install(extension);
  const harness = await Harness.open(
    new MemoryStorage(),
    { models, registry, settings: { retry: { enabled: false } } },
    ctx,
  );
  harnesses.push(harness);
  const conversation = await harness.createConversation(
    {
      ownership: { kind: "ownerless" },
      agent: { model: { provider: "faux", modelId: "m" }, extensions: [extension] },
    },
    ctx,
  );
  const submission = await conversation.submit({ type: "input", content: "pick one" }, ctx);
  const taskId = await until(() => tracker.tasks(Number(conversation.id))[0], "the parked call");
  return { harness, taskId, runs, submission };
}

describe("settleOwnerWait", () => {
  it("wakes the parked call once; settling it again is not pending", async () => {
    const { harness, taskId, runs, submission } = await parkedChoice();
    const answer = (choice: string) => ({
      doc: ChoiceDoc,
      notPending: () => new ChoiceNotPendingError(`${taskId} is not waiting`),
      pending: (doc: { status: string }) => doc.status === "pending",
      write: (doc: { status: string; choice: string | null }) => {
        doc.status = "chosen";
        doc.choice = choice;
      },
    });

    await settleOwnerWait(harness, taskId, answer("red"), ctx);
    await expect(settleOwnerWait(harness, taskId, answer("blue"), ctx)).rejects.toThrow(
      ChoiceNotPendingError,
    );
    const settled = await submission.wait(ctx);
    expect(settled.status).toBe("done");
    await expect(settleOwnerWait(harness, taskId, answer("green"), ctx)).rejects.toThrow(
      ChoiceNotPendingError,
    );
    expect(runs).toEqual(["parked", "red"]);
  }, 20_000);
});
