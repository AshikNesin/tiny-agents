import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-ai";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createTestApp } from "../../helpers";
import {
  loadModelConfig,
  syncPluginModels,
} from "../../../../apps/web/src/server/api/models/models.config";
import { pluginProviders } from "../../../../apps/web/src/server/plugins";
import { definePlugin } from "../../../../packages/plugin/src/index";
import type { AppPlugin } from "../../../../apps/web/src/server/plugins";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  seedBot,
  until,
} from "../../fixtures";
import { useFreshTestDatabase } from "../../fixtures/test-db";

const app = createTestApp();
let token = "";

beforeEach(async () => {
  await useFreshTestDatabase();
  token = await authToken("inference-plugin@example.com");
  await resetAppTables();
});
afterEach(closeAppRuntime);

function localModelPlugin(): AppPlugin {
  const local = fauxProvider({
    provider: "local-llm",
    models: [{ id: "tiny", name: "Tiny local model" }],
  });
  local.setResponses(
    Array.from({ length: 5 }, () => fauxAssistantMessage(fauxText("Hello from the local model"))),
  );
  return definePlugin({ id: "local-llm", inference: () => [local.provider] });
}

async function withPlugin(plugin: AppPlugin) {
  const runtime = await openAppRuntime();
  const providers = pluginProviders([plugin]);
  for (const provider of providers) runtime.models.setProvider(provider);
  await syncPluginModels(providers);
  runtime.applyModelConfig(await loadModelConfig());
  return runtime;
}

describe("inference plugins", () => {
  it("add their models to the catalog, and a bot on one answers through the plugin's provider", async () => {
    const runtime = await withPlugin(localModelPlugin());

    const listed = await app.request("/api/v1/models", {
      headers: { authorization: `Bearer ${token}` },
    });
    const { models } = (await listed.json()).data as {
      models: { id: string; name: string; providerKind: string; available: boolean }[];
    };
    expect(models.find((model) => model.id === "local-llm/tiny")).toMatchObject({
      name: "Tiny local model",
      providerKind: "plugin",
      available: true,
    });

    const bot = await seedBot({ name: "Local", modelId: "local-llm/tiny" });
    const sent = await app.request(`/api/v1/bots/${bot.id}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ requestId: "local-model-1", text: "hi" }),
    });
    expect(sent.status).toBe(200);
    await until(async () => {
      const chat = await runtime.readChat(Number(bot.conversationId));
      return chat.messages.at(-1)?.text === "Hello from the local model";
    }, "the local model's reply");
  });

  it("marks a plugin's provider failing once the plugin is gone, and keeps its models", async () => {
    await withPlugin(localModelPlugin());

    await syncPluginModels([]);

    const accounts = await app.request("/api/v1/models/providers", {
      headers: { authorization: `Bearer ${token}` },
    });
    const listed = (await accounts.json()).data.accounts as {
      id: string;
      status: string;
      statusDetail?: string;
    }[];
    expect(listed.find((account) => account.id === "local-llm")).toMatchObject({
      status: "unreachable",
      statusDetail: "Its plugin is not installed any more.",
    });
    const refresh = await app.request("/api/v1/models/providers/local-llm/refresh", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(refresh.status).toBe(400);
  });

  it("refuses a plugin provider whose id a saved provider already has", async () => {
    await openAppRuntime();
    const clashing = fauxProvider({ provider: "faux", models: [{ id: "x", name: "X" }] });

    await expect(syncPluginModels([clashing.provider])).rejects.toThrow(
      `A plugin's model provider uses the id "faux", which a provider in Settings → Models already has. Give the plugin's provider another id.`,
    );
  });
});
