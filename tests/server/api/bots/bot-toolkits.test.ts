import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  createMcpCapability,
  createToolSearchCapability,
} from "../../../../packages/agent/src/index";
import { definePlugin } from "../../../../packages/plugin/src/index";
import { EMPTY_MODEL_CONFIG } from "../../../../packages/models/src/index";
import { appEnv } from "../../../../apps/web/src/server/env";
import { setFeature } from "../../../../apps/web/src/server/api/options/features";
import {
  pluginToolsets,
  reinstallPluginToolsets,
  type AppPlugin,
} from "../../../../apps/web/src/server/plugins";
import { mailCapability } from "../../app/agent/engine-harness";
import { closeAppRuntime, openAppRuntime } from "../../fixtures";
import {
  botToolkits,
  connectionCapabilityId,
  connectionTools,
  missingToolkits,
  parseDisabledTools,
  parseTools,
  TOOL_SEARCH_TOOLKIT,
  VISION_TOOLKIT,
} from "../../../../apps/web/src/server/api/bots/bot-toolkits";
import {
  closeAgentRuntime,
  openAgentRuntime,
} from "../../../../apps/web/src/server/api/bots/bots.runtime";
import { fakeCatalog } from "../../fixtures/runtime";

const catalog = fakeCatalog();

function connection(slug: string, count: number, off = 0) {
  const names = Array.from({ length: count }, (_, i) => `t${i}`);
  return {
    slug,
    toolsCache: JSON.stringify(names.map((name) => ({ name }))),
    disabledTools: JSON.stringify(names.slice(0, off)),
  };
}

const CORE_BOT = ["bots", "self-improve", "bot-builder", "today", "questions", "vault"];

const notesPlugin: AppPlugin = definePlugin({
  id: "notes",
  defaults: { bots: ["notes", "notes-admin"], projectBots: ["notes"] },
});

describe("botToolkits", () => {
  it("gives every bot the plugins' default toolsets, the core's, tool search, and vision for a model that cannot see images", () => {
    expect(botToolkits({ modelId: "known-model" }, catalog, [notesPlugin])).toEqual([
      "notes",
      "notes-admin",
      ...CORE_BOT,
      "attachments",
      VISION_TOOLKIT,
      TOOL_SEARCH_TOOLKIT,
    ]);
    expect(botToolkits({ modelId: "vision-model" }, catalog, [notesPlugin])).toEqual([
      "notes",
      "notes-admin",
      ...CORE_BOT,
      "attachments",
      TOOL_SEARCH_TOOLKIT,
    ]);
    expect(botToolkits({ modelId: "gone-model" }, catalog, [])).toContain(VISION_TOOLKIT);
  });

  it("gives a project chat only what plugins name for project bots, and no vault or bot builder", () => {
    expect(
      botToolkits({ modelId: "vision-model", projectId: "p1" }, catalog, [notesPlugin]),
    ).toEqual(["notes", "today", "questions", "attachments", TOOL_SEARCH_TOOLKIT]);
  });

  it("gives a project chat its project's threads, but no shell, browser or vault, from the shipped plugins", () => {
    const project = botToolkits({ modelId: "vision-model", projectId: "p1" }, catalog);
    expect(project).toContain("project");
    expect(project).not.toContain("sandbox");
    expect(project).not.toContain("browser");
    expect(project).not.toContain("vault");
  });

  it("adds each linked connection", () => {
    const small = connection("small", 3);
    const large = connection("large", 40);
    expect(
      botToolkits({ modelId: "vision-model", connections: [small, large] }, catalog, []),
    ).toEqual([...CORE_BOT, "attachments", "mcp:small", "mcp:large", TOOL_SEARCH_TOOLKIT]);
  });
});

describe("a plugin's feature switch", () => {
  const mailer: AppPlugin = definePlugin({
    id: "mailer",
    feature: "browser",
    toolsets: () => [mailCapability([])],
    defaults: { bots: ["mail"] },
  });
  const input = { env: appEnv({}), config: EMPTY_MODEL_CONFIG };

  afterEach(async () => {
    setFeature("browser", true);
    await closeAppRuntime();
  });

  it("leaves the plugin's toolsets out while its switch is off", () => {
    setFeature("browser", false);
    expect(pluginToolsets(input, [mailer])).toEqual([]);
    expect(pluginToolsets(input).map((toolset) => toolset.id)).not.toContain("browser");
    setFeature("browser", true);
    expect(pluginToolsets(input, [mailer]).map((toolset) => toolset.id)).toEqual(["mail"]);
  });

  it("gives bots the plugin's toolsets, and expects them installed, only while its switch is on", () => {
    setFeature("browser", false);
    expect(botToolkits({ modelId: "vision-model" }, catalog, [mailer])).not.toContain("mail");
    expect(missingToolkits([], [mailer])).not.toContain("mail");
    setFeature("browser", true);
    expect(botToolkits({ modelId: "vision-model" }, catalog, [mailer])).toContain("mail");
    expect(missingToolkits([], [mailer])).toContain("mail");
  });

  it("uninstalls and reinstalls the plugin's toolsets as its switch changes", async () => {
    const runtime = await openAppRuntime();
    const installed = () => runtime.listCapabilities().map((capability) => capability.id);
    reinstallPluginToolsets(runtime, input, [mailer]);
    expect(installed()).toContain("mail");
    setFeature("browser", false);
    reinstallPluginToolsets(runtime, input, [mailer]);
    expect(installed()).not.toContain("mail");
    setFeature("browser", true);
    reinstallPluginToolsets(runtime, input, [mailer]);
    expect(installed()).toContain("mail");
  });
});

describe("a connection's tools", () => {
  it("installs the cached (or live) tools minus those turned off", () => {
    const row = { toolsCache: '[{"name":"a"},{"name":"b"}]', disabledTools: '["a"]' };
    expect(connectionTools(row).map((tool) => tool.name)).toEqual(["b"]);
    expect(
      connectionTools(row, [
        { name: "a", inputSchema: {} },
        { name: "c", inputSchema: {} },
      ]).map((tool) => tool.name),
    ).toEqual(["c"]);
  });

  it("drops a cached tool that has no name or a schema that is not an object", () => {
    expect(
      parseTools('[{"title":"nameless"},{"name":"a","inputSchema":"x"},{"name":"b"}]'),
    ).toEqual([{ name: "b" }]);
  });

  it("reads unreadable columns as no tools and nothing turned off", () => {
    expect(parseTools("not json")).toEqual([]);
    expect(parseTools('{"name":"a"}')).toEqual([]);
    expect(parseTools('[null,{"name":"a"}]')).toEqual([{ name: "a" }]);
    expect(parseDisabledTools("not json")).toEqual(new Set());
    expect(parseDisabledTools('["a",1]')).toEqual(new Set(["a"]));
  });
});

describe("selected ids match installed ones", () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await closeAgentRuntime().catch(() => undefined);
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("reports an id the runtime lacks", () => {
    expect(
      missingToolkits([...CORE_BOT, "attachments", "notes", VISION_TOOLKIT], [notesPlugin]),
    ).toEqual(["notes-admin", TOOL_SEARCH_TOOLKIT]);
  });

  it("every built-in a bot selects is installed by the server's runtime", async () => {
    const dir = await mkdtemp(join(tmpdir(), "bot-toolkits-"));
    dirs.push(dir);
    const runtime = await openAgentRuntime({
      storePath: join(dir, "agent.db"),
      env: process.env,
      models: "live",
      onFatal: () => undefined,
      onReport: () => undefined,
    });
    expect(missingToolkits(runtime.listCapabilities().map((c) => c.id))).toEqual([]);
    await runtime.close();
  }, 20_000);

  it("names connections as the ConnectionManager installs them, and tool search as the runtime does", () => {
    expect(createToolSearchCapability().id).toBe(TOOL_SEARCH_TOOLKIT);
    const mcp = createMcpCapability({
      slug: "demo",
      name: "Demo",
      url: "https://mcp.example.com",
      tools: [],
      call: async () => ({ content: [] }),
    });
    expect(mcp.id).toBe(connectionCapabilityId("demo"));
  });
});
