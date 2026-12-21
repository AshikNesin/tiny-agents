import type { Context as PiContext } from "@earendil-works/pi-ai";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { fauxAssistantMessage, fauxText } from "../../../../packages/agent/src/testing";
import {
  createAttachmentsToolkit,
  createBotBuilderCapability,
  createSelfImproveCapability,
  createVaultToolkit,
} from "../../../../packages/agent/src/index";
import { appEnv } from "../../../../apps/web/src/server/env";
import { pluginToolsets } from "../../../../apps/web/src/server/plugins";
import { createBotCreationStore } from "../../../../apps/web/src/server/api/bots/bot-builder.store";
import { createInstructionsStore } from "../../../../apps/web/src/server/api/bots/self-improve.store";
import { createAttachmentStore } from "../../../../apps/web/src/server/api/uploads/uploads.store";
import { api, createTestApp } from "../../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  TEST_MODEL,
  until,
} from "../../fixtures";
import { useFreshTestDatabase } from "../../fixtures/test-db";

const STATIC_TOKEN_CEILING = 4_000;
const CHARS_PER_TOKEN = 4;

const app = createTestApp();
let token = "";

beforeEach(async () => {
  await useFreshTestDatabase();
  token = await authToken("prompt-budget@example.com");
});
afterEach(async () => closeAppRuntime());

interface StaticPrefix {
  sections: Record<string, string>;
  tools: { name: string }[];
  tokens: number;
}

async function firstRequest(
  options: { codemodeInlineBudget?: number } = {},
): Promise<StaticPrefix> {
  const requests: PiContext[] = [];
  const runtime = await openAppRuntime({
    ...options,
    respondWith: (context) => {
      requests.push(structuredClone(context));
      return fauxAssistantMessage(fauxText("ok"));
    },
  });
  const installed = new Set(runtime.listCapabilities().map((capability) => capability.id));
  for (const capability of [
    createSelfImproveCapability(createInstructionsStore()),
    createBotBuilderCapability(createBotCreationStore()),
    createVaultToolkit({ broker: { list: async () => [] } as never }),
    createAttachmentsToolkit(
      createAttachmentStore({ attachmentIds: (id) => runtime.attachmentIds(id) }),
      {},
    ),
    ...pluginToolsets({ env: appEnv({}) }),
  ]) {
    if (!installed.has(capability.id)) runtime.installCapability(capability);
  }
  await resetAppTables();
  const bot = await api<{ id: string }>(app, "/api/v1/bots", {
    method: "POST",
    token,
    json: { name: "Budget", description: "", systemPrompt: "Be brief.", modelId: TEST_MODEL },
  });
  const sent = await api(app, `/api/v1/bots/${bot.body.data!.id}/messages`, {
    method: "POST",
    token,
    json: { requestId: "prompt-budget-0001", text: "hello" },
  });
  expect(sent.status).toBe(200);
  await until(() => requests.length > 0, "the first model request");
  const system = requests[0]!.messages.find((message) => message.role === "system") as unknown as {
    sections: Record<string, string>;
    toolsAdded: { name: string }[];
  };
  return {
    sections: system.sections,
    tools: system.toolsAdded,
    tokens: Math.ceil(JSON.stringify(system).length / CHARS_PER_TOKEN),
  };
}

describe("what every request of a default bot carries before its first message", () => {
  it("stays under the static token ceiling", async () => {
    const prefix = await firstRequest();
    expect(
      prefix.tokens,
      `The sections and tool schemas a default bot sends on every request grew past ` +
        `${STATIC_TOKEN_CEILING} estimated tokens. Move the new text behind a tool the model ` +
        `loads when it needs it (a cataloged toolkit, a skill), or raise STATIC_TOKEN_CEILING ` +
        `in this file if every turn needs it.`,
    ).toBeLessThan(STATIC_TOKEN_CEILING);
  });

  it("lists cataloged tools by name, without their signatures", async () => {
    const prefix = await firstRequest();
    expect(prefix.sections.codemode).not.toContain("declare const tools");
    expect(prefix.sections.codemode).toContain("## memory");
    expect(prefix.sections.tool_directory).toContain("create_task");
    expect(prefix.tools.map((tool) => tool.name)).toContain("find_tools");
  });

  it("inlines signatures again when given a codemode inline budget", async () => {
    const prefix = await firstRequest({ codemodeInlineBudget: 3000 });
    expect(prefix.sections.codemode).toContain("declare const tools");
  });
});
