import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, RouterProvider, Routes, createMemoryRouter } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { NewVaultItem } from "../../../apps/web/src/core-plugins/vault/web/NewVaultItem";
import { VaultList } from "../../../apps/web/src/core-plugins/vault/web/VaultList";
import { VaultItemDetail } from "../../../apps/web/src/core-plugins/vault/web/VaultItemDetail";
import { StepUpProvider } from "@/components/vault/StepUp";
import type {
  VaultItem,
  VaultItemDetail as Detail,
  VaultOverview,
} from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  api.get("/bots", () => []);
});

const key: VaultItem = {
  id: "v1",
  handle: "openweather",
  kind: "api_key",
  backend: "local",
  audience: "bots",
  label: "OpenWeather",
  username: null,
  origins: [],
  hosts: ["api.openweathermap.org"],
  inject: { as: "header", name: "Authorization", format: "Bearer {value}" },
  tools: [],
  effectiveTools: ["http_request"],
  bots: null,
  approval: "per_conversation",
  effectiveApproval: "per_conversation",
  allowUnattended: true,
  whenToUse: null,
  card: null,
  hasTotp: false,
  disabled: false,
  field: null,
  lastUsedAt: null,
  lastUsedBy: null,
  createdAt: FIXED_NOW,
  updatedAt: FIXED_NOW,
};

const wrap = (ui: React.ReactElement) =>
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <StepUpProvider>{ui}</StepUpProvider>
      </GrootUIProvider>
    </AppQueryProvider>,
  );

describe("New API key", () => {
  it("asks for a name, the key and where it goes, filling the host for a known service", async () => {
    api.post("/vault/items", (request) => ({ ...key, ...(request.body as object) }));
    api.get("/vault/items/:handle", () => ({ item: key }));
    const user = userEvent.setup();
    wrap(
      <MemoryRouter initialEntries={["/vault/new/api_key"]}>
        <Routes>
          <Route path="/vault/new/api_key" element={<NewVaultItem kind="api_key" />} />
          <Route path="/vault/items/:handle" element={<p>Item page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "New API key" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Name"), "OpenWeather");
    expect(screen.getByLabelText("Website or API host")).toHaveValue("api.openweathermap.org");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Paste the key")).toBeInTheDocument();
    expect(screen.queryByLabelText("Handle")).not.toBeVisible();

    await user.type(screen.getByLabelText("Key"), "sk-123");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Item page")).toBeInTheDocument();
    expect(api.sent("POST", "/vault/items").map((request) => request.body)).toEqual([
      expect.objectContaining({
        kind: "api_key",
        title: "OpenWeather",
        values: { value: "sk-123" },
        policy: expect.objectContaining({
          handle: "openweather",
          hosts: ["api.openweathermap.org"],
          allowUnattended: true,
        }),
      }),
    ]);
  });

  it("will not save a key with nowhere to send it", async () => {
    const user = userEvent.setup();
    wrap(
      <MemoryRouter>
        <NewVaultItem kind="api_key" />
      </MemoryRouter>,
    );
    await user.type(screen.getByLabelText("Name"), "Acme");
    await user.type(screen.getByLabelText("Key"), "k");
    expect(screen.getByText("Say where the key is sent, so bots can use it")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

describe("vault list New item", () => {
  it("opens the chosen form straight from a menu, with no picker dialog or backend name", async () => {
    api.get("/vault", (): VaultOverview => ({
      backends: [
        {
          name: "local",
          configured: true,
          read: { state: "ready" },
          write: { state: "ready" },
          capabilities: { create: true },
        } as VaultOverview["backends"][number],
      ],
      primaryBackend: "local",
      items: [key],
      unlinked: [],
      kindDefaults: { login: [], card: [], identity: [], api_key: [] },
      movableToOnePassword: 0,
    }));
    const user = userEvent.setup();
    wrap(
      <MemoryRouter initialEntries={["/vault"]}>
        <Routes>
          <Route path="/vault" element={<VaultList />} />
          <Route path="/vault/new/:kind" element={<p>New form</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("OpenWeather")).toBeInTheDocument();
    expect(screen.queryByText("Local")).toBeNull();
    expect(screen.queryByText("Backends")).toBeNull();
    await user.click(screen.getByRole("button", { name: "New item" }));
    await user.click(await screen.findByRole("menuitem", { name: "API key" }));
    expect(await screen.findByText("New form")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("vault item policy", () => {
  it("asks before leaving with an unsaved change to who may use it", async () => {
    const detail = {
      item: key,
      title: "OpenWeather",
      urls: [],
      fields: ["value"],
      stale: false,
      capabilities: { create: true, update: true, reveal: true },
      events: [],
    } as unknown as Detail;
    api.get("/vault/items/:handle", () => detail);
    const router = createMemoryRouter(
      [
        { path: "/vault/items/:handle", element: <VaultItemDetail handle="openweather" /> },
        { path: "/vault", element: <p>Vault list</p> },
      ],
      { initialEntries: ["/vault", "/vault/items/openweather"], initialIndex: 1 },
    );
    const user = userEvent.setup();
    wrap(<RouterProvider router={router} />);
    const hosts = await screen.findByLabelText("Sent only to");
    await user.type(hosts, "{Enter}api.example.com");
    await user.click(screen.getByRole("link", { name: "Back" }));

    expect(await screen.findByText("Discard unsaved changes?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByText("Vault list")).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("Sent only to")).toBeInTheDocument());
  });
});
