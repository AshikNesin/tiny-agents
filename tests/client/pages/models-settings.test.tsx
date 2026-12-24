/**
 * @vitest-environment jsdom
 *
 * Settings → Models (issue #179): an owner with no model picks a template,
 * checks which models the endpoint lists, and connects the ones they keep.
 * Step-up is fresh here; the step-up prompt has its own suite.
 */
import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { ModelsSettings } from "@/pages/settings/models/ModelsSettings";
import { EditConnectionDialog } from "@/pages/settings/models/EditConnectionDialog";
import { StepUpProvider } from "@/components/vault/StepUp";
import { vaultApi } from "@/lib/vault-api";
import { ConfirmProvider } from "@groot/ui/primitives";
import type { Deleted } from "../../../apps/web/src/shared/api/common";
import type {
  Account,
  AccountList,
  AccountModel,
  DiscoveredModel,
  DiscoveredModels,
  ModelsResponse,
  ProviderTemplate,
  RolesResponse,
  TailnetGatewayData,
} from "../../../apps/web/src/shared/api/models";
import type { StepUpToken } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { ApiFailure, fakeApi } from "../fakes/api";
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
const ROLES: RolesResponse = {
  roles: {
    bot_default: unset,
    memory_capture: unset,
    chat_title: unset,
    vision: unset,
    classifier: unset,
    self_heal: unset,
  },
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

const found = (upstreamId: string, name: string): DiscoveredModel => ({
  upstreamId,
  name,
  type: "chat",
  contextWindow: 200_000,
  maxOutputTokens: 32_000,
  imageInput: true,
  reasoning: true,
  compat: null,
  known: true,
});

let api: ReturnType<typeof fakeApi>;

const accountsAre = (accounts: Account[]) =>
  api.get("/models/providers", (): AccountList => ({ accounts, templates: TEMPLATES }));
const discovers = (models: DiscoveredModel[]) =>
  api.post("/models/discover", (): DiscoveredModels => ({ models }));
const deletions = () => api.requests.filter((request) => request.method === "DELETE");

beforeEach(async () => {
  api = fakeApi();
  accountsAre([]);
  api.get("/models/roles", () => ROLES);
  api.get("/models", () => CATALOG);
  api.get("/models/providers/:id/available", (): DiscoveredModels => ({ models: [] }));
  api.post("/vault/step-up", () => STEP_UP);
  await vaultApi.confirmWithPassword("correct horse");
});

describe("Settings → Models", () => {
  it("offers the gateway found on the tailnet next to the owner's provider, at its address", async () => {
    const gateway: ProviderTemplate = {
      id: "tiny-ai-gateway",
      label: "tiny-ai-gateway",
      kind: "tiny-ai-gateway",
      baseUrl: "http://localhost:8080",
      keyless: true,
      privateNetwork: true,
    };
    api.get("/models/providers", (): AccountList => ({
      accounts: [account([])],
      templates: [...TEMPLATES, gateway],
    }));
    api.get("/models/tailnet-gateway", (): TailnetGatewayData => ({
      gateway: { baseUrl: "http://tiny-ai-gateway", keyless: true },
    }));
    api.post("/models/providers", () => ({ ...account([]), id: "gw" }));
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <ModelsSettings />
        </ConfirmProvider>
      </AppQueryProvider>,
    );

    expect(await screen.findByText("tiny-ai-gateway is on your tailnet")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Connect" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() =>
      expect(
        api.requests.find(({ method, path }) => method === "POST" && path === "/models/providers")
          ?.body,
      ).toEqual({
        kind: "tiny-ai-gateway",
        baseUrl: "http://tiny-ai-gateway",
        name: "tiny-ai-gateway",
        allowPrivateNetwork: true,
        settings: {},
        discovery: "follow",
        models: [],
      }),
    );
  });

  it("says the models failed to load instead of a blank page, and retries", async () => {
    let fail = true;
    api.get("/models/providers", (): AccountList => {
      if (fail) throw new ApiFailure(500, "Internal server error");
      return { accounts: [], templates: TEMPLATES };
    });
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );

    expect(await screen.findByText("Couldn't load models")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No model is set up")).toBeInTheDocument();
  });

  it("offers templates when nothing is set up, then connects the models the owner keeps", async () => {
    discovers([
      found("claude-sonnet-4-6", "Claude Sonnet 4.6"),
      found("claude-haiku-4-5", "Claude Haiku 4.5"),
    ]);
    api.post("/models/providers", () => ({ ...account([]), id: "a1" }));
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );

    expect(await screen.findByText("No model is set up")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Anthropic" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Endpoint")).toHaveValue("https://api.anthropic.com");
    await user.type(within(dialog).getByLabelText("API key"), "sk-ant-api-test");
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: "Add every model it lists, and the ones it adds later",
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Check models" }));

    await user.click(await within(dialog).findByRole("checkbox", { name: "Claude Haiku 4.5" }));
    expect(api.sent("POST", "/models/discover")[0]!.body).toEqual(
      expect.objectContaining({
        kind: "anthropic",
        baseUrl: "https://api.anthropic.com",
        apiKey: "sk-ant-api-test",
      }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(api.sent("POST", "/models/providers")).toHaveLength(1));
    const created = api.sent("POST", "/models/providers")[0]!;
    expect(created.body).toEqual(
      expect.objectContaining({
        kind: "anthropic",
        name: "Anthropic",
        discovery: "auto",
        models: ["claude-sonnet-4-6"],
      }),
    );
    expect(created.headers.get("X-Vault-Step-Up")).toBeNull();
  });

  it("connects a custom endpoint from its URL and key alone, following its list", async () => {
    api.post("/models/providers", () => ({ ...account([]), id: "gw" }));
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Custom endpoint" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: "Kind" })).toHaveTextContent(
      "Detect automatically",
    );
    await user.type(within(dialog).getByLabelText("Endpoint"), "https://llm.example.com");
    await user.type(within(dialog).getByLabelText("API key"), "sk-gw-test");
    expect(
      within(dialog).getByRole("checkbox", {
        name: "Add every model it lists, and the ones it adds later",
      }),
    ).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(api.sent("POST", "/models/providers")).toHaveLength(1));
    expect(api.sent("POST", "/models/providers")[0]!.body).toEqual(
      expect.objectContaining({
        kind: "auto",
        baseUrl: "https://llm.example.com",
        apiKey: "sk-gw-test",
        discovery: "follow",
        models: [],
      }),
    );
  });

  it("starts at the key for a known provider, links where to get one, and connects every model with Enter", async () => {
    api.post("/models/providers", () => ({ ...account([]), id: "a1" }));
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Anthropic" }));
    const dialog = await screen.findByRole("dialog");
    const key = within(dialog).getByLabelText("API key");
    expect(key).toHaveFocus();
    expect(within(dialog).getByRole("link", { name: "Get a key ↗" })).toHaveAttribute(
      "href",
      "https://console.anthropic.com/settings/keys",
    );
    expect(within(dialog).getByLabelText("Endpoint")).not.toBeVisible();
    await user.keyboard("sk-ant-api-test{Enter}");
    await waitFor(() => expect(api.sent("POST", "/models/providers")).toHaveLength(1));
    expect(api.sent("POST", "/models/providers")[0]!.body).toEqual(
      expect.objectContaining({
        kind: "anthropic",
        apiKey: "sk-ant-api-test",
        discovery: "follow",
      }),
    );
  });

  it("says under the key why checking the models failed", async () => {
    api.post("/models/discover", () => {
      throw new ApiFailure(400, "The provider rejected the key");
    });
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Anthropic" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("checkbox", {
        name: "Add every model it lists, and the ones it adds later",
      }),
    );
    await user.type(within(dialog).getByLabelText("API key"), "bad{Enter}");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The provider rejected the key",
    );
    expect(within(dialog).getByLabelText("API key")).toHaveAttribute("aria-invalid", "true");
  });

  it("saves a new key with Enter in the edit dialog", async () => {
    api.put("/models/providers/:id/connection", () => account([]));
    let closed = false;
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <StepUpProvider>
          <EditConnectionDialog account={account([])} onClose={() => (closed = true)} />
        </StepUpProvider>
      </AppQueryProvider>,
    );
    await user.type(await screen.findByLabelText("API key"), "sk-ant-new{Enter}");
    await waitFor(() => expect(closed).toBe(true));
    expect(
      api.sent("PUT", "/models/providers/acc1/connection").map((request) => request.body),
    ).toEqual([{ apiKey: "sk-ant-new" }]);
  });

  it("starts an aggregator's list with nothing checked", async () => {
    discovers([found("a/one", "One"), found("b/two", "Two")]);
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "OpenRouter" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("API key"), "sk-or-test");
    await user.click(within(dialog).getByRole("button", { name: "Check models" }));
    expect(await within(dialog).findByText("0 of 2 selected")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Connect" })).toBeDisabled();
  });
});

function account(models: Partial<AccountModel>[]): Account {
  return {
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
    checkedAt: "2026-11-08T10:00:00.000Z",
    version: 1,
    credential: { hint: "sk-…a1B2", backend: "local" },
    models: models.map((model, index) => ({
      id: `m${index + 1}`,
      upstreamId: `claude-${index + 1}`,
      name: `Claude ${index + 1}`,
      type: "chat",
      source: "discovered",
      enabled: true,
      contextWindow: 200_000,
      maxOutputTokens: 32_000,
      imageInput: true,
      reasoning: true,
      overrides: {},
      compat: null,
      missing: false,
      usedBy: 0,
      ...model,
    })),
  };
}

describe("Settings → Models · delete", () => {
  beforeEach(() => {
    accountsAre([
      account([
        { id: "m1", upstreamId: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
        { id: "m2", upstreamId: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      ]),
    ]);
    api.delete("/models/:id", (): Deleted => ({ deleted: true }));
  });

  const openModels = async (user: ReturnType<typeof userEvent.setup>) => {
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <ModelsSettings />
        </ConfirmProvider>
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Anthropic" }));
  };

  it("deletes a model only after the owner confirms", async () => {
    const user = userEvent.setup();
    await openModels(user);
    await user.click(await screen.findByRole("button", { name: "Delete Claude Haiku 5.5" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Delete Claude Haiku 5.5?")).toBeInTheDocument();
    expect(deletions()).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.sent("DELETE", "/models/m1")).toHaveLength(1));
    expect(api.sent("DELETE", "/models/m1")[0]!.query.has("moveTo")).toBe(false);
  });

  it("keeps the model when the owner cancels", async () => {
    const user = userEvent.setup();
    await openModels(user);
    await user.click(await screen.findByRole("button", { name: "Delete Claude Haiku 5.5" }));

    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(deletions()).toEqual([]);
  });

  it("goes straight to picking a replacement when a bot uses the model", async () => {
    accountsAre([
      account([
        { id: "m1", upstreamId: "claude-haiku-5-5", name: "Claude Haiku 5.5", usedBy: 1 },
        { id: "m2", upstreamId: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      ]),
    ]);
    api.delete("/models/:id", (req): Deleted => {
      if (!req.query.has("moveTo")) {
        throw new ApiFailure(409, "Model in use", "CONFLICT", {
          in_use: { bots: [{ name: "Helper" }] },
        });
      }
      return { deleted: true };
    });
    const user = userEvent.setup();
    await openModels(user);
    await user.click(await screen.findByRole("button", { name: "Delete Claude Haiku 5.5" }));

    const dialog = await screen.findByRole("dialog", { name: "Claude Haiku 5.5 is in use" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Used by 1 bot \(Helper\)\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(api.sent("DELETE", "/models/m1").filter((r) => r.query.has("moveTo"))).toEqual([]);
  });
});

describe("Settings → Models · account summary", () => {
  it("says when the account was last checked as a relative time", async () => {
    accountsAre([{ ...account([{}]), checkedAt: "2026-11-06T05:30:00.000Z" }]);
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <ModelsSettings />
        </ConfirmProvider>
      </AppQueryProvider>,
    );

    expect(
      await screen.findByText(
        "Anthropic · api.anthropic.com · sk-…a1B2 · Local · 1 model · checked an hour ago",
      ),
    ).toBeTruthy();
  });

  it("names 1Password as the key's vault", async () => {
    accountsAre([
      {
        ...account([{}]),
        checkedAt: "2026-11-06T05:30:00.000Z",
        credential: { hint: "sk-…a1B2", backend: "onepassword" },
      },
    ]);
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <ModelsSettings />
        </ConfirmProvider>
      </AppQueryProvider>,
    );

    expect(
      await screen.findByText(
        "Anthropic · api.anthropic.com · sk-…a1B2 · 1Password · 1 model · checked an hour ago",
      ),
    ).toBeTruthy();
  });
});

describe("Settings → Models · Add models kinds", () => {
  it("offers the API kinds and no Claude plan", async () => {
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ModelsSettings />
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Anthropic" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("combobox", { name: "Kind" }));
    const kinds = (await screen.findAllByRole("option")).map((option) => option.textContent);
    expect(kinds).toEqual([
      "Detect automatically",
      "Anthropic",
      "OpenAI Chat",
      "OpenAI Responses",
      "Gemini",
      "Cloudflare AI Gateway",
      "tiny-ai-gateway",
    ]);
  });
});

describe("Settings → Models · Default models (Auto-review)", () => {
  it("lists classifier models before chat models and saves a chat model for Auto-review", async () => {
    accountsAre([
      account([
        { id: "m1", upstreamId: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
        { id: "m2", upstreamId: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" },
      ]),
      {
        ...account([
          {
            id: "c1",
            upstreamId: "typesafe/jev",
            name: "Jev",
            type: "classifier",
          },
        ]),
        id: "gw1",
        name: "Gateway",
        kind: "cloudflare-ai-gateway",
      },
    ]);
    api.get("/models/roles", () => ({
      roles: {
        ...ROLES.roles,
        classifier: { modelId: "m1", fallback: true },
      },
    }));
    api.put("/models/roles", () => ({
      roles: {
        ...ROLES.roles,
        classifier: { modelId: "m2", fallback: false },
      },
    }));
    const user = userEvent.setup();
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <ModelsSettings />
        </ConfirmProvider>
      </AppQueryProvider>,
    );

    expect(
      await screen.findByText(
        "Checks risky steps and approves safe ones. If none is set, uses a configured chat model.",
      ),
    ).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Auto-review" });
    expect(trigger).toHaveTextContent("Anthropic / Claude Haiku 5.5");

    await user.click(trigger);
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining("Jev"),
      expect.stringContaining("Claude Haiku 5.5"),
      expect.stringContaining("Claude Sonnet 5.5"),
    ]);

    await user.click(options[2]!);
    await waitFor(() => expect(api.sent("PUT", "/models/roles")).toHaveLength(1));
    expect(api.sent("PUT", "/models/roles")[0]!.body).toEqual({ classifier: "m2" });
  });
});
