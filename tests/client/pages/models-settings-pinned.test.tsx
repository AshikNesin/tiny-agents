/**
 * @vitest-environment jsdom
 *
 * Settings → Models: ticking No limit on a Claude plan saves `maxTurns: "unlimited"` and disables the Max turns field.
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { ModelsSettings } from "@/pages/settings/models/ModelsSettings";
import { vaultApi } from "@/lib/vault-api";
import type { ClaudeCodeAccount, ClaudeCodeStatus } from "../../../apps/web/src/shared/api/bots";
import type {
  Account,
  AccountList,
  AccountModel,
  DiscoveredModels,
  ModelsResponse,
  ProviderTemplate,
  Roles,
  RolesResponse,
} from "../../../apps/web/src/shared/api/models";
import type { StepUpToken } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const TEMPLATES: ProviderTemplate[] = [
  { id: "anthropic", label: "Anthropic", kind: "anthropic", baseUrl: "https://api.anthropic.com" },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "openai-chat",
    baseUrl: "https://openrouter.ai/api/v1",
    aggregator: true,
  },
];

const unset = { modelId: null, fallback: true };
const ROLES: Roles = {
  bot_default: unset,
  code_default: unset,
  memory_capture: unset,
  chat_title: unset,
  vision: unset,
  classifier: unset,
};
const CATALOG: ModelsResponse = {
  models: [],
  defaultModelId: null,
  canAnswer: false,
  providers: [],
};
const STEP_UP: StepUpToken = {
  token: "step-up-token",
  expiresAt: Date.parse(FIXED_NOW) + 10 * 60_000,
};
const ENGINE: ClaudeCodeStatus = {
  enabled: true,
  fallback: "gateway",
  configured: true,
  mode: "sandbox",
  workerHost: "sandbox.test",
};
const CLAUDE_ACCOUNT: ClaudeCodeAccount = {
  state: "ready",
  loggedIn: true,
  subscription: true,
  plan: "max",
};
const AVAILABLE: DiscoveredModels = {
  models: [
    {
      upstreamId: "claude-c",
      name: "Claude C",
      type: "chat",
      contextWindow: 100_000,
      maxOutputTokens: 8_000,
      imageInput: false,
      reasoning: false,
      compat: null,
      known: true,
    },
  ],
};

const model = (id: string, overrides: Partial<AccountModel> = {}): AccountModel => ({
  id,
  upstreamId: id,
  name: id.toUpperCase(),
  type: "chat",
  source: "discovered",
  enabled: true,
  contextWindow: 200_000,
  maxOutputTokens: 32_000,
  imageInput: false,
  reasoning: false,
  overrides: {},
  compat: null,
  missing: false,
  usedBy: 0,
  ...overrides,
});

const account = (overrides: Partial<Account>): Account => ({
  id: "acc1",
  name: "Anthropic",
  kind: "anthropic",
  baseUrl: "https://api.anthropic.com",
  viaProviderId: null,
  settings: {},
  discovery: "auto",
  allowPrivateNetwork: false,
  enabled: true,
  status: "ok",
  statusDetail: null,
  checkedAt: "2026-11-05T10:00:00.000Z",
  version: 1,
  credential: { hint: "sk-…a1B2", backend: "local" },
  models: [],
  ...overrides,
});

const ACCOUNTS: Account[] = [
  account({
    models: [
      model("claude-a", { imageInput: true, reasoning: true, usedBy: 2 }),
      model("claude-b", { enabled: false, missing: true, usedBy: 1 }),
      model("guard", { type: "classifier" }),
    ],
  }),
  account({
    id: "gw",
    name: "Gateway",
    kind: "cloudflare-ai-gateway",
    baseUrl: null,
    status: "key_rejected",
    statusDetail: "401 from the gateway",
    checkedAt: null,
    settings: { customProviders: [{ slug: "custom-zai", basePath: "" }] },
    models: [model("custom-zai/glm"), model("custom-other/x"), model("openai/gpt")],
  }),
  account({
    id: "via",
    name: "Through gateway",
    kind: "openai-chat",
    viaProviderId: "gw",
    credential: null,
    enabled: false,
    status: "unchecked",
    models: [],
  }),
  account({
    id: "plan",
    name: "Claude plan",
    kind: "claude-plan",
    baseUrl: null,
    credential: null,
    settings: { fallbackModelId: "claude-a", maxTurns: 40 },
    models: [model("opus")],
  }),
  account({
    id: "local",
    name: "Local",
    kind: "openai-chat",
    baseUrl: "http://localhost:11434/v1",
    allowPrivateNetwork: true,
    status: "unreachable",
    models: [model("llama")],
  }),
  account({ id: "faux", name: "Faux", kind: "faux", baseUrl: null, credential: null }),
];

let api: ReturnType<typeof fakeApi>;

function load(accounts: Account[] = ACCOUNTS, roles: Roles = ROLES) {
  api.get("/models/providers", (): AccountList => ({ accounts, templates: TEMPLATES }));
  api.get("/models/roles", (): RolesResponse => ({ roles }));
}

async function mount() {
  const result = render(
    <AppQueryProvider>
      <ConfirmProvider>
        <MemoryRouter>
          <ModelsSettings />
        </MemoryRouter>
      </ConfirmProvider>
    </AppQueryProvider>,
  );
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return result;
}

const user = userEvent.setup();

const ALL_FEATURES_ON = {
  sandbox: true,
  browser: true,
  computer: true,
  webSearch: true,
  voice: true,
};

beforeEach(async () => {
  api = fakeApi();
  api.get("/models", () => CATALOG);
  api.get("/models/providers/:id/available", () => AVAILABLE);
  api.get("/claude-code/status", () => ENGINE);
  api.get("/claude-code/account", () => CLAUDE_ACCOUNT);
  api.get("/features", () => ({ features: ALL_FEATURES_ON, plugins: ["claude-code"] }));
  api.post("/vault/step-up", () => STEP_UP);
  await vaultApi.confirmWithPassword("correct horse");
});

describe("Settings → Models, pinned", () => {
  it("max turns: invalid, then no limit", async () => {
    load();
    await mount();
    await screen.findByText("Default models");
    await user.click(screen.getByRole("button", { name: "Claude plan" }));
    const input = screen.getByLabelText("Max turns");
    await user.clear(input);
    await user.type(input, "5000");
    load(
      ACCOUNTS.map((a) =>
        a.id === "plan" ? { ...a, settings: { ...a.settings, maxTurns: "unlimited" } } : a,
      ),
    );
    api.patch("/models/providers/:id", () => ({
      ...ACCOUNTS[3]!,
      settings: { ...ACCOUNTS[3]!.settings, maxTurns: "unlimited" },
    }));
    await user.click(screen.getByRole("checkbox", { name: "No limit" }));
    await waitFor(() => expect(screen.getByLabelText("Max turns")).toBeDisabled());
    expect(api.sent("PATCH", "/models/providers/plan")[0]!.body).toEqual({ maxTurns: "unlimited" });
  });
});
