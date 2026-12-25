import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { ConnectionsList } from "../../../apps/web/src/core-plugins/connections/web/ConnectionsList";
import { StepUpProvider } from "@/components/vault/StepUp";
import { vaultApi } from "@/lib/vault-api";
import type { Connection } from "../../../apps/web/src/core-plugins/connections/contract";
import type { StepUpToken } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

function connection(partial: Partial<Connection> & { id: string; name: string }): Connection {
  return {
    slug: partial.id,
    url: `https://${partial.id}.example.test/mcp`,
    transport: "streamable-http",
    authType: "oauth",
    headerName: null,
    hasSecret: false,
    secretRef: null,
    tools: [],
    allBots: false,
    botIds: [],
    status: "connected",
    createdAt: FIXED_NOW,
    ...partial,
  };
}

function renderList() {
  return render(
    <AppQueryProvider>
      <GrootUIProvider>
        <StepUpProvider>
          <MemoryRouter initialEntries={["/connections"]}>
            <Routes>
              <Route path="/connections" element={<ConnectionsList />} />
              <Route path="/connections/:id" element={<p>Connection page</p>} />
            </Routes>
          </MemoryRouter>
        </StepUpProvider>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

const STEP_UP: StepUpToken = {
  token: "step-up-token",
  expiresAt: Date.parse(FIXED_NOW) + 10 * 60_000,
};

describe("ConnectionsList", () => {
  beforeEach(async () => {
    api = fakeApi();
    api.post("/vault/step-up", () => STEP_UP);
    await vaultApi.confirmWithPassword("correct horse");
  });

  it("signs a connection in from its row, without opening the connection page", async () => {
    const popup = { location: { href: "about:blank" }, close: vi.fn() };
    vi.stubGlobal(
      "open",
      vi.fn(() => popup),
    );
    api.get("/connections", () => [
      connection({ id: "linear", name: "Linear", status: "needs_auth" }),
      connection({ id: "notion", name: "Notion" }),
    ]);
    api.post("/connections/:id/authorize", () => ({
      authorizationUrl: "https://linear.example.test/oauth?s=1",
    }));
    const user = userEvent.setup();
    renderList();

    await user.click(await screen.findByRole("button", { name: "Sign in to Linear" }));

    await waitFor(() => expect(popup.location.href).toBe("https://linear.example.test/oauth?s=1"));
    expect(api.sent("POST", "/connections/linear/authorize")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Sign in to Notion" })).not.toBeInTheDocument();
    expect(screen.queryByText("Connection page")).not.toBeInTheDocument();
  });

  it("says once that sign-in is left when the popup is blocked after adding", async () => {
    vi.stubGlobal(
      "open",
      vi.fn(() => null),
    );
    const created = connection({ id: "linear", name: "Linear", status: "needs_auth" });
    api.get("/connections", () => []);
    api.post("/connections", () => created);
    api.post("/connections/:id/authorize", () => ({
      authorizationUrl: "https://linear.example.test/oauth?s=1",
    }));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderList();

    await user.click((await screen.findAllByRole("button", { name: "Add connection" }))[0]!);
    await user.type(await screen.findByLabelText("Name"), "Linear");
    await user.type(screen.getByLabelText("URL"), "https://linear.example.test/mcp");
    await user.click(screen.getByRole("combobox", { name: "Authentication type" }));
    await user.click(await screen.findByRole("option", { name: "Sign in (OAuth)" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Added. Finish sign-in on the connection page")).toBeVisible();
    expect(await screen.findByText("Connection page")).toBeInTheDocument();
    expect(screen.queryByText("Connection added")).not.toBeInTheDocument();
    expect(screen.queryByText("Allow pop-ups to finish signing in")).not.toBeInTheDocument();
  });
});
