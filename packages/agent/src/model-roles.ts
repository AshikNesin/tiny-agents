import type { BuildProvidersOptions, ModelCatalog, RoleSpecs } from "@groot/ai";

export type ModelRole =
  | "bot_default"
  | "memory_capture"
  | "chat_title"
  | "vision"
  | "classifier"
  | "self_heal";

const botThenDefault = {
  fallback: [{ context: "bot" }, { role: "bot_default" }],
} as const;

export const MODEL_ROLES: RoleSpecs<ModelRole> = {
  bot_default: { fallback: [{ first: "chat" }] },
  memory_capture: botThenDefault,
  chat_title: botThenDefault,
  self_heal: botThenDefault,
  vision: { fallback: [{ first: "vision" }] },
  classifier: {
    accepts: ["classifier", "chat"],
    fallback: [
      { first: "classifier" },
      { setting: "self_heal" },
      { setting: "chat_title" },
      { context: "bot" },
      { role: "bot_default" },
    ],
  },
};

export type BotModelCatalog = ModelCatalog<ModelRole>;

export const MODEL_PROVIDERS = {
  appName: "tiny-agents",
  kinds: {
    plugin: {
      label: "Plugin",
      defaults: { contextWindow: 128_000, maxOutputTokens: 16_384 },
    },
  },
} satisfies BuildProvidersOptions;
