/**
 * @vitest-environment jsdom
 *
 * Settings → MCP → Assistants: the owner gives a connected assistant a bot
 * and answers the tool calls that wait for approval.
 */
import React from "react";
import { render as renderBare, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { AssistantsSettings } from "../../../apps/web/src/core-plugins/assistants/web/AssistantsSettings";
import type { Assistant } from "../../../apps/web/src/core-plugins/assistants/contract";
import { fakeApi } from "../fakes/api";
import { signedInAs } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

const grok: Assistant = {
  id: "a1",
  clientId: "api_key:3",
  bot: null,
  lastCallAt: null,
  createdAt: "2026-12-11T10:00:00.000Z",
  approvals: [],
  calls: [],
};

let api: ReturnType<typeof fakeApi>;

function serve(assistants: Assistant[]) {
  api.get("/assistants", () => assistants);
  api.get("/mcp/keys", () => [
    { id: 3, name: "Grok", prefix: "ta_", lastUsedAt: null, expiresAt: null, createdAt: "x" },
  ]);
  api.get("/mcp/connections", () => []);
  api.get("/bots", () => [{ id: "b1", name: "Grok's hands" }]);
}

beforeEach(() => {
  api = fakeApi();
});

describe("AssistantsSettings", () => {
  it("is a card on the Settings page, under Use from other apps", async () => {
    serve([grok]);
    signedInAs(api, "owner");
    api.get("/mcp/server", () => ({ url: "https://app.test/mcp" }));
    api.get("/t3code", () => new Promise<never>(() => {}));
    api.get("/options", () => ({ options: [] }));
    render(
      <GrootUIProvider>
        <MemoryRouter initialEntries={["/settings/mcp"]}>
          <Routes>
            <Route path="/settings/*" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </GrootUIProvider>,
    );
    expect(
      await screen.findByRole("heading", { level: 1, name: "Use from other apps" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Grok (API key)")).toBeInTheDocument();
    expect(screen.getByText("No bot: it can only see who you are")).toBeInTheDocument();
  });

  it("names a connection after its API key and says it has no bot yet", async () => {
    serve([grok]);
    render(<AssistantsSettings />);
    expect(await screen.findByText("Grok (API key)")).toBeInTheDocument();
    expect(screen.getByText("No bot: it can only see who you are")).toBeInTheDocument();
  });

  it("sends the bot the owner picks", async () => {
    serve([grok]);
    api.put("/assistants/:id/bot", () => ({ ...grok, bot: { id: "b1", name: "Grok's hands" } }));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<AssistantsSettings />);

    await user.click(await screen.findByRole("combobox", { name: "Bot for Grok (API key)" }));
    await user.click(await screen.findByRole("option", { name: "Grok's hands" }));

    await vi.waitFor(() => expect(api.sent("PUT", "/assistants/a1/bot")).toHaveLength(1));
    const sent = api.sent("PUT", "/assistants/a1/bot")[0]!;
    expect(sent.params).toEqual({ id: "a1" });
    expect(sent.body).toEqual({ botId: "b1" });
    expect(await screen.findByText("No tool calls yet")).toBeInTheDocument();
  });

  it("shows a waiting tool call and sends the owner's approval", async () => {
    const waiting: Assistant = {
      ...grok,
      bot: { id: "b1", name: "Grok's hands" },
      approvals: [{ taskId: 42, tool: "browser_fill_secret", subject: "power-co" }],
    };
    serve([waiting]);
    api.post("/assistants/:id/approvals/:taskId", () => ({ ...waiting, approvals: [] }));
    render(<AssistantsSettings />);

    expect(await screen.findByText("browser_fill_secret")).toBeInTheDocument();
    expect(screen.getByText("power-co")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));

    await vi.waitFor(() => expect(api.sent("POST", `/assistants/a1/approvals/42`)).toHaveLength(1));
    const sent = api.sent("POST", `/assistants/a1/approvals/42`)[0]!;
    expect(sent.params).toEqual({ id: "a1", taskId: "42" });
    expect(sent.body).toEqual({ decision: "approved" });
    await vi.waitFor(() =>
      expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument(),
    );
  });

  it("sends a denial", async () => {
    const waiting: Assistant = {
      ...grok,
      bot: { id: "b1", name: "Grok's hands" },
      approvals: [{ taskId: 7, tool: "vault" }],
    };
    serve([waiting]);
    api.post("/assistants/:id/approvals/:taskId", () => ({ ...waiting, approvals: [] }));
    render(<AssistantsSettings />);

    await userEvent.click(await screen.findByRole("button", { name: "Deny" }));
    await vi.waitFor(() =>
      expect(api.sent("POST", `/assistants/a1/approvals/7`)[0]?.body).toEqual({
        decision: "denied",
      }),
    );
  });
});
