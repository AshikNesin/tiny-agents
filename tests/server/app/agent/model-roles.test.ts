import {
  createModelCatalog,
  type ModelConfig,
  type ModelRow,
  type ProviderAccount,
} from "@groot/ai";
import { describe, expect, it } from "vite-plus/test";
import { MODEL_ROLES, type ModelRole } from "../../../../packages/agent/src/model-roles";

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

const registry = { getModel: () => undefined, getModelOfType: () => undefined };

const catalogOf = (config: ModelConfig<ModelRole>) =>
  createModelCatalog(config, registry, MODEL_ROLES);

const base: ModelConfig<ModelRole> = {
  providers: [
    account({ id: "anth", name: "Anthropic · Work", kind: "anthropic" }),
    account({ id: "oai", name: "OpenAI", kind: "openai-responses" }),
  ],
  models: [
    row({ id: "sonnet", providerId: "anth", upstreamId: "claude-sonnet-4-6", imageInput: true }),
    row({ id: "gpt", providerId: "oai", upstreamId: "gpt-5" }),
    row({ id: "gpt-old", providerId: "oai", upstreamId: "gpt-4", missing: true }),
  ],
  roles: {},
};

describe("Model roles", () => {
  it("resolves roles with their documented fallbacks", () => {
    const catalog = catalogOf(base);
    expect(catalog.forRole("bot_default")?.id).toBe("sonnet");
    expect(catalog.forRole("vision")?.id).toBe("sonnet");
    expect(catalog.forRole("chat_title", { bot: "gpt" })?.id).toBe("gpt");
    expect(catalog.forRole("memory_capture", { bot: "gpt" })?.id).toBe("gpt");
    expect(catalog.forRole("classifier")?.id).toBe("sonnet");
    expect(catalog.roleIsSet("classifier")).toBe(false);

    const set = catalogOf({ ...base, roles: { bot_default: "gpt", chat_title: "gpt" } });
    expect(set.forRole("bot_default")?.id).toBe("gpt");
    expect(set.forRole("chat_title", { bot: "sonnet" })?.id).toBe("gpt");
    expect(set.forRole("classifier")?.id).toBe("gpt");
    expect(set.roleIsSet("chat_title")).toBe(true);
    expect(set.roleIsSet("classifier")).toBe(false);
    expect(set.roleIsSet("vision")).toBe(false);
  });

  it("resolves the classifier role across dedicated classifiers and chat fallbacks", () => {
    const empty = catalogOf({ providers: [], models: [], roles: {} });
    expect(empty.forRole("classifier")).toBeUndefined();
    expect(empty.roleIsSet("classifier")).toBe(false);

    const withClassifier: ModelConfig<ModelRole> = {
      ...base,
      providers: [
        ...base.providers,
        account({
          id: "gw",
          name: "Gateway",
          kind: "cloudflare-ai-gateway",
          settings: { accountId: "acc", gatewayId: "gate" },
        }),
      ],
      models: [
        ...base.models,
        row({ id: "jev", providerId: "gw", upstreamId: "typesafe/jev", type: "classifier" }),
      ],
      roles: {},
    };

    const autoClassifier = catalogOf(withClassifier);
    expect(autoClassifier.forRole("classifier")?.id).toBe("jev");
    expect(autoClassifier.roleIsSet("classifier")).toBe(false);

    const explicitClassifier = catalogOf({
      ...withClassifier,
      roles: { classifier: "jev" },
    });
    expect(explicitClassifier.forRole("classifier")?.id).toBe("jev");
    expect(explicitClassifier.roleIsSet("classifier")).toBe(true);

    const explicitChat = catalogOf({
      ...withClassifier,
      roles: { classifier: "gpt" },
    });
    expect(explicitChat.forRole("classifier")?.id).toBe("gpt");
    expect(explicitChat.roleIsSet("classifier")).toBe(true);

    const disabledClassifier = catalogOf({
      ...withClassifier,
      models: withClassifier.models.map((m) => (m.id === "jev" ? { ...m, enabled: false } : m)),
      roles: { self_heal: "gpt", chat_title: "sonnet" },
    });
    expect(disabledClassifier.forRole("classifier")?.id).toBe("gpt");
    expect(disabledClassifier.roleIsSet("classifier")).toBe(false);

    const viaChatTitle = catalogOf({ ...base, roles: { chat_title: "gpt" } });
    expect(viaChatTitle.forRole("classifier", { bot: "sonnet" })?.id).toBe("gpt");

    const viaBot = catalogOf(base);
    expect(viaBot.forRole("classifier", { bot: "gpt" })?.id).toBe("gpt");
    expect(viaBot.forRole("classifier")?.id).toBe("sonnet");

    const missingExplicit = catalogOf({ ...base, roles: { classifier: "gpt-old" } });
    expect(missingExplicit.roleIsSet("classifier")).toBe(false);
    expect(missingExplicit.forRole("classifier")?.id).toBe("sonnet");
  });

  it("skips a role whose model can't run", () => {
    const catalog = catalogOf({ ...base, roles: { bot_default: "gpt-old" } });
    expect(catalog.forRole("bot_default")?.id).toBe("sonnet");
  });

  it("uses the bot's own model for self-heal, then the one for new bots", () => {
    const catalog = catalogOf({ ...base, roles: { bot_default: "gpt" } });
    expect(catalog.forRole("self_heal", { bot: "sonnet" })?.id).toBe("sonnet");
    expect(catalog.forRole("self_heal")?.id).toBe("gpt");
  });
});
