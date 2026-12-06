import { createModels } from "@earendil-works/pi-ai/models";
import { describe, expect, it } from "vite-plus/test";
import { createModelCatalog } from "../../../../packages/models/src/model-catalog";
import { discoverModels, resolveCapabilities } from "../../../../packages/models/src/discovery";
import type {
  ModelConfig,
  ModelRow,
  ProviderAccount,
} from "../../../../packages/models/src/config";
import { buildProviders, classifierProviderId } from "../../../../packages/models/src/kinds";
import { testUnsavedModel } from "../../../../packages/models/src/test-call";

const account = (overrides: Partial<ProviderAccount> & Pick<ProviderAccount, "id" | "kind">) =>
  ({
    name: overrides.id,
    baseUrl: null,
    hasCredential: true,
    viaProviderId: null,
    settings: {},
    enabled: true,
    status: "ok",
    statusDetail: null,
    ...overrides,
  }) satisfies ProviderAccount;

const row = (overrides: Partial<ModelRow> & Pick<ModelRow, "id" | "providerId">): ModelRow => ({
  upstreamId: overrides.id,
  name: overrides.id,
  type: "chat",
  enabled: true,
  contextWindow: 100_000,
  maxOutputTokens: 8_000,
  imageInput: false,
  reasoning: false,
  compat: null,
  missing: false,
  ...overrides,
});

const credentials = { resolve: async (id: string) => `key-${id}` };

function catalogOf(config: ModelConfig, harnesses: ReadonlySet<string> = new Set(["claude-code"])) {
  const models = createModels();
  for (const provider of buildProviders(config, credentials)) models.setProvider(provider);
  return { catalog: createModelCatalog(config, models, harnesses), models };
}

const base: ModelConfig = {
  providers: [
    account({ id: "anth", name: "Anthropic · Work", kind: "anthropic" }),
    account({ id: "oai", name: "OpenAI", kind: "openai-responses" }),
    account({ id: "plan", name: "Claude plan", kind: "claude-plan", hasCredential: false }),
  ],
  models: [
    row({ id: "sonnet", providerId: "anth", upstreamId: "claude-sonnet-4-6", imageInput: true }),
    row({ id: "gpt", providerId: "oai", upstreamId: "gpt-5" }),
    row({ id: "gpt-old", providerId: "oai", upstreamId: "gpt-4", missing: true }),
    row({ id: "plan-sonnet", providerId: "plan", upstreamId: "claude-sonnet-4-6" }),
  ],
  roles: {},
};

describe("Model catalog", () => {
  it("lists models by account name and routes each to its account's pi provider", () => {
    const { catalog } = catalogOf(base);
    expect(catalog.list().map((m) => m.id)).toEqual(["sonnet", "plan-sonnet", "gpt", "gpt-old"]);
    expect(catalog.get("sonnet")).toMatchObject({
      providerName: "Anthropic · Work",
      providerKind: "anthropic",
      engine: "pi",
      vision: true,
      available: true,
    });
    expect(catalog.route("gpt")).toEqual({ engine: "pi", providerId: "oai", upstreamId: "gpt-5" });
    expect(catalog.piModel("sonnet")).toMatchObject({
      id: "claude-sonnet-4-6",
      provider: "anth",
      api: "anthropic-messages",
      baseUrl: "https://api.anthropic.com",
      input: ["text", "image"],
    });
  });

  it("takes the engine from the provider kind: a Claude plan model runs on claude-code", () => {
    const { catalog } = catalogOf(base);
    expect(catalog.get("plan-sonnet")).toMatchObject({
      engine: "claude-code",
      note: "uses your Claude plan",
    });
    expect(catalog.route("plan-sonnet")).toMatchObject({ engine: "claude-code" });
    expect(catalog.piModel("plan-sonnet")).toBeUndefined();
    expect(catalog.claudePlan()).toEqual({ enabled: true });
  });

  it("marks a Claude plan model unavailable, and the plan off, while no claude-code harness is installed", () => {
    const { catalog } = catalogOf(base, new Set());
    expect(catalog.get("plan-sonnet")).toMatchObject({
      available: false,
      unavailableReason: "no_harness",
    });
    expect(catalog.route("plan-sonnet")).toBeUndefined();
    expect(catalog.claudePlan()).toEqual({ enabled: false });
  });

  it("reads the Claude plan's max turns or unlimited, ignoring anything else", () => {
    const withMaxTurns = (maxTurns: unknown) =>
      catalogOf({
        ...base,
        providers: base.providers.map((p) =>
          p.kind === "claude-plan" ? { ...p, settings: { ...p.settings, maxTurns } } : p,
        ),
      }).catalog.claudePlan();
    expect(withMaxTurns(250)).toEqual({ enabled: true, maxTurns: 250 });
    expect(withMaxTurns("unlimited")).toEqual({ enabled: true, maxTurns: "unlimited" });
    expect(withMaxTurns("250")).toEqual({ enabled: true });
    expect(withMaxTurns(0)).toEqual({ enabled: true });
  });

  it("says why a model can't run, and routes nothing for it", () => {
    const { catalog } = catalogOf({
      ...base,
      providers: base.providers.map((p) =>
        p.id === "anth"
          ? { ...p, status: "locked" as const }
          : p.id === "oai"
            ? { ...p, enabled: false }
            : p,
      ),
    });
    expect(catalog.get("sonnet")).toMatchObject({ available: false, unavailableReason: "locked" });
    expect(catalog.get("gpt")).toMatchObject({ unavailableReason: "disabled" });
    expect(catalog.route("sonnet")).toBeUndefined();
    expect(catalogOf(base).catalog.get("gpt-old")).toMatchObject({ unavailableReason: "missing" });
  });

  it("resolves roles with their documented fallbacks", () => {
    const { catalog } = catalogOf(base);
    expect(catalog.forRole("bot_default")?.id).toBe("sonnet");
    expect(catalog.forRole("vision")?.id).toBe("sonnet");
    expect(catalog.forRole("chat_title", { bot: "gpt" })?.id).toBe("gpt");
    expect(catalog.forRole("memory_capture", { bot: "plan-sonnet" })?.id).toBe("sonnet");
    expect(catalog.forRole("classifier")).toBeUndefined();

    const set = catalogOf({ ...base, roles: { bot_default: "gpt", chat_title: "gpt" } }).catalog;
    expect(set.forRole("bot_default")?.id).toBe("gpt");
    expect(set.forRole("chat_title", { bot: "sonnet" })?.id).toBe("gpt");
    expect(set.roleIsSet("chat_title")).toBe(true);
    expect(set.roleIsSet("vision")).toBe(false);
  });

  it("gives titles a model a side call can run when the default is a Claude plan model (#382)", () => {
    const { catalog } = catalogOf({ ...base, roles: { bot_default: "plan-sonnet" } });
    expect(catalog.forRole("bot_default")?.id).toBe("plan-sonnet");
    expect(catalog.forRole("chat_title")?.id).toBe("sonnet");
    expect(catalog.forRole("memory_capture", { bot: "plan-sonnet" })?.id).toBe("sonnet");
    const planOnly = catalogOf({
      ...base,
      models: base.models.filter((m) => m.providerId === "plan"),
      roles: {},
    }).catalog;
    expect(planOnly.forRole("chat_title")).toBeUndefined();
  });

  it("starts a native Code thread on its own role, else the bot default, always on pi", () => {
    expect(catalogOf(base).catalog.forRole("code_default")?.id).toBe("sonnet");

    const followsBots = catalogOf({ ...base, roles: { bot_default: "gpt" } }).catalog;
    expect(followsBots.forRole("code_default")?.id).toBe("gpt");
    expect(followsBots.roleIsSet("code_default")).toBe(false);

    const own = catalogOf({ ...base, roles: { bot_default: "gpt", code_default: "sonnet" } });
    expect(own.catalog.forRole("code_default")?.id).toBe("sonnet");
    expect(own.catalog.roleIsSet("code_default")).toBe(true);

    const plan = catalogOf({
      ...base,
      roles: { bot_default: "plan-sonnet", code_default: "plan-sonnet" },
    }).catalog;
    expect(plan.forRole("code_default")?.id).toBe("sonnet");
    expect(plan.roleIsSet("code_default")).toBe(false);
  });

  it("skips a role whose model can't run", () => {
    const { catalog } = catalogOf({ ...base, roles: { bot_default: "gpt-old" } });
    expect(catalog.forRole("bot_default")?.id).toBe("sonnet");
  });

  it("can answer once some chat model can run", () => {
    expect(catalogOf(base).catalog.canAnswer()).toBe(true);
    expect(catalogOf({ providers: [], models: [], roles: {} }).catalog.canAnswer()).toBe(false);
  });

  it("lists accounts with their status and model count, never a key", () => {
    const summaries = catalogOf(base).catalog.providers();
    expect(summaries.find((p) => p.id === "oai")).toEqual({
      id: "oai",
      name: "OpenAI",
      kind: "openai-responses",
      status: "ok",
      enabled: true,
      modelCount: 2,
    });
    expect(JSON.stringify(summaries)).not.toContain("key-");
  });
});

describe("Provider kinds", () => {
  it("builds nothing for a disabled account or a Claude plan", () => {
    const ids = buildProviders(
      {
        ...base,
        providers: base.providers.map((p) => (p.id === "oai" ? { ...p, enabled: false } : p)),
      },
      credentials,
    ).map((p) => p.id);
    expect(ids).toEqual(["anth"]);
  });

  it("resolves an account's key through the resolver, per request", async () => {
    const models = createModels();
    for (const provider of buildProviders(base, credentials)) models.setProvider(provider);
    const auth = await models.getAuth("anth");
    expect(auth).toMatchObject({ auth: { apiKey: "key-anth" } });
  });

  it("routes a gateway route's models through its gateway account, on the gateway's key", async () => {
    const config: ModelConfig = {
      providers: [
        account({
          id: "gw",
          kind: "cloudflare-ai-gateway",
          settings: { accountId: "acc", gatewayId: "gate" },
        }),
        account({
          id: "zai",
          kind: "openai-chat",
          hasCredential: false,
          viaProviderId: "gw",
          settings: { upstream: "custom-zai", basePath: "/api/coding/paas/v4/" },
        }),
      ],
      models: [
        row({ id: "glm", providerId: "zai", upstreamId: "glm-5.3-flash" }),
        row({ id: "jev", providerId: "gw", upstreamId: "typesafe/jev", type: "classifier" }),
      ],
      roles: { classifier: "jev" },
    };
    const { catalog, models } = catalogOf(config);
    expect(catalog.piModel("glm")?.baseUrl).toBe(
      "https://gateway.ai.cloudflare.com/v1/acc/gate/custom-zai/api/coding/paas/v4",
    );
    expect(await models.getAuth("zai")).toMatchObject({
      auth: { headers: { "cf-aig-authorization": "Bearer key-gw", Authorization: null } },
    });
    expect(catalog.route("jev")?.providerId).toBe(classifierProviderId("gw"));
    expect(catalog.classifierModel("jev")).toMatchObject({
      id: "typesafe/jev",
      baseUrl: "https://api.cloudflare.com/client/v4/accounts/acc/ai",
    });
  });

  it("sends a keyless account's requests without a key", async () => {
    const models = createModels();
    const config: ModelConfig = {
      providers: [
        account({
          id: "ollama",
          kind: "openai-chat",
          baseUrl: "http://localhost:11434/v1",
          hasCredential: false,
        }),
      ],
      models: [row({ id: "llama", providerId: "ollama" })],
      roles: {},
    };
    for (const provider of buildProviders(config, credentials)) models.setProvider(provider);
    expect(await models.getAuth("ollama")).toMatchObject({ auth: { apiKey: "no-key" } });
  });
});

describe("Cloudflare AI Gateway accounts (issue #216)", () => {
  const gateway = account({
    id: "gw",
    kind: "cloudflare-ai-gateway",
    settings: {
      accountId: "acc",
      gatewayId: "gate",
      customProviders: [{ slug: "custom-zai-coding-plan", basePath: "api/coding/paas/v4" }],
    },
  });
  const config: ModelConfig = {
    providers: [gateway],
    models: [
      row({ id: "sonnet", providerId: "gw", upstreamId: "claude-sonnet-5-5", reasoning: true }),
      row({ id: "glm", providerId: "gw", upstreamId: "custom-zai-coding-plan/glm-5.3-flash" }),
      row({ id: "jev", providerId: "gw", upstreamId: "typesafe/jev-1.14.0", type: "classifier" }),
    ],
    roles: {},
  };

  it("serves a custom provider's model from its own gateway URL, under its bare id", () => {
    const { catalog } = catalogOf(config);
    expect(catalog.route("glm")).toEqual({
      engine: "pi",
      providerId: "gw:custom-zai-coding-plan",
      upstreamId: "glm-5.3-flash",
    });
    expect(catalog.piModel("glm")).toMatchObject({
      id: "glm-5.3-flash",
      api: "openai-completions",
      baseUrl:
        "https://gateway.ai.cloudflare.com/v1/acc/gate/custom-zai-coding-plan/api/coding/paas/v4",
    });
    expect(catalog.route("sonnet")).toMatchObject({
      providerId: "gw",
      upstreamId: "claude-sonnet-5-5",
    });
  });

  it("routes a custom provider's model added by id, unset in the settings, to its own URL", () => {
    const { catalog } = catalogOf({
      ...config,
      providers: [{ ...gateway, settings: { accountId: "acc", gatewayId: "gate" } }],
    });
    expect(catalog.route("glm")).toMatchObject({
      providerId: "gw:custom-zai-coding-plan",
      upstreamId: "glm-5.3-flash",
    });
    expect(catalog.piModel("glm")?.baseUrl).toBe(
      "https://gateway.ai.cloudflare.com/v1/acc/gate/custom-zai-coding-plan",
    );
  });

  it("sends a custom provider's requests on the gateway's token", async () => {
    const { models } = catalogOf(config);
    expect(await models.getAuth("gw:custom-zai-coding-plan")).toMatchObject({
      auth: { headers: { "cf-aig-authorization": "Bearer key-gw", Authorization: null } },
    });
  });

  it("never sends thinking 'disabled' to a model that always thinks adaptively", () => {
    const sonnet = catalogOf(config).catalog.piModel("sonnet")!;
    expect(sonnet.thinkingLevelMap).toMatchObject({ off: null });
  });

  it("gives a gateway Claude model Anthropic's native tool changes, whatever flags its row sets", () => {
    const { catalog } = catalogOf({
      ...config,
      models: config.models.map((model) =>
        model.id === "sonnet" ? { ...model, compat: { supportsStrictMode: false } } : model,
      ),
    });
    expect(catalog.piModel("sonnet")?.compat).toMatchObject({
      supportsStrictMode: false,
      supportsMidConvoToolChanges: true,
    });
  });

  it("takes a custom model's capabilities from what pi-ai knows of its name", () => {
    expect(
      resolveCapabilities("cloudflare-ai-gateway", null, "custom-zai-coding-plan/glm-5.3-flash"),
    ).toMatchObject({
      known: true,
      reasoning: true,
      compat: expect.objectContaining({ thinkingFormat: "zai" }),
    });
  });

  it("names the gateway's Workers AI models so they aren't mistaken for the owner's", async () => {
    const found = await discoverModels({
      kind: "cloudflare-ai-gateway",
      baseUrl: null,
      get: async () => ({ status: 500, body: "" }),
    });
    expect(
      found.find((m) => m.upstreamId === "workers-ai/@cf/zai-org/glm-5.3-flash")?.name,
    ).toMatch(/\(Workers AI\)$/);
  });
});

describe("prompt caching on Claude models reached through an aggregator", () => {
  async function requestBody(config: ModelConfig, modelId: string) {
    const { catalog, models } = catalogOf(config);
    const bodies: unknown[] = [];
    const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 400 });
    };
    await models.completeSimple(
      catalog.piModel(modelId)!,
      {
        systemPrompt: "You are a bot.",
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: "hi" }],
            timestamp: 1,
          },
        ],
      },
      { fetch, maxRetries: 0 } as Parameters<typeof models.completeSimple>[2],
    );
    return JSON.stringify(bodies[0]);
  }

  it("sends a gateway anthropic/ model to Cloudflare's native Anthropic endpoint, which caches", () => {
    const { catalog } = catalogOf({
      providers: [
        account({
          id: "gw",
          kind: "cloudflare-ai-gateway",
          settings: { accountId: "acc", gatewayId: "gate" },
        }),
      ],
      models: [
        row({
          id: "opus",
          providerId: "gw",
          upstreamId: "anthropic/claude-opus-5-5",
        }),
      ],
      roles: {},
    });
    expect(catalog.route("opus")).toMatchObject({
      providerId: "gw",
      upstreamId: "claude-opus-5-5",
    });
    expect(catalog.piModel("opus")).toMatchObject({
      id: "claude-opus-5-5",
      api: "anthropic-messages",
      baseUrl:
        "https://gateway.ai.cloudflare.com/v1/{CLOUDFLARE_ACCOUNT_ID}/{CLOUDFLARE_GATEWAY_ID}/anthropic",
    });
  });

  it("tests an unsaved gateway anthropic/ model on the native endpoint", async () => {
    const urls: string[] = [];
    const fetch = async (url: string | URL | Request) => {
      urls.push(String(url));
      return new Response("{}", { status: 400 });
    };
    await testUnsavedModel(
      {
        providers: [
          account({
            id: "gw",
            kind: "cloudflare-ai-gateway",
            settings: { accountId: "acc", gatewayId: "gate" },
          }),
        ],
        models: [
          row({
            id: "opus",
            providerId: "gw",
            upstreamId: "anthropic/claude-opus-5-5",
          }),
        ],
        roles: {},
      },
      credentials,
      "gw",
      "anthropic/claude-opus-5-5",
      { fetch },
    );
    expect(urls).toEqual([
      expect.stringContaining("gateway.ai.cloudflare.com/v1/acc/gate/anthropic/v1/messages"),
    ]);
  });

  it("marks cache breakpoints on Claude models served by OpenRouter", async () => {
    const body = await requestBody(
      {
        providers: [
          account({
            id: "or",
            kind: "openai-chat",
            baseUrl: "https://openrouter.ai/api/v1",
          }),
        ],
        models: [
          row({
            id: "opus",
            providerId: "or",
            upstreamId: "anthropic/claude-opus-5.5",
          }),
        ],
        roles: {},
      },
      "opus",
    );
    expect(body).toContain('"cache_control":{"type":"ephemeral"}');
  });
});
