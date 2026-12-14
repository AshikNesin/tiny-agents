import React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { AppShell } from "@/components/shell/AppShell";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import { fakeApi } from "../../fakes/api";
import { signedInAs } from "../../fakes/viewer";
import { AppQueryProvider } from "../../query-provider";

vi.mock("@/lib/sse", async () => (await import("../../fakes/sse")).sseModule);

let api: ReturnType<typeof fakeApi>;

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderShell(role: "owner" | "guest", path: string) {
  signedInAs(api, role);
  render(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/settings/*" element={<SettingsPage />} />
              <Route path="*" element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </GrootUIProvider>,
    { wrapper: AppQueryProvider },
  );
}

const sections = () => screen.findByRole("navigation", { name: "Settings sections" });

function groupLinks(nav: HTMLElement) {
  return Array.from(nav.querySelectorAll("ul")).map((list) => ({
    label: list.previousElementSibling?.textContent,
    links: within(list)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  }));
}

beforeEach(() => {
  api = fakeApi();
  api.get("/bots", () => []);
  api.get("/code/status", () => ({ harnesses: [] }));
  api.get("/models", () => ({ models: [], defaultModelId: null }));
  useBotsStore.setState({ bots: [] });
  useCodeStore.setState({ harnesses: [] });
});

describe("the settings sidebar", () => {
  it("replaces the app sidebar on a settings page and groups the sections", async () => {
    renderShell("owner", "/settings/appearance");

    const nav = await sections();
    await within(nav).findByRole("link", { name: "Models" });
    expect(groupLinks(nav)).toEqual([
      {
        label: "You",
        links: [
          ["Account", "/settings/account"],
          ["Appearance", "/settings/appearance"],
          ["Security", "/settings/security"],
          ["Notifications", "/settings/notifications"],
        ],
      },
      {
        label: "Bots",
        links: [
          ["Models", "/settings/models"],
          ["People", "/settings/people"],
          ["Skills", "/skills"],
          ["Memory", "/memory"],
          ["Connections", "/connections"],
          ["Vault", "/vault"],
        ],
      },
      {
        label: "System",
        links: [
          ["MCP", "/settings/mcp"],
          ["Features", "/settings/features"],
          ["Configuration", "/settings/configuration"],
          ["Backup", "/settings/backup"],
          ["Updates", "/settings/updates"],
        ],
      },
    ]);
    expect(within(nav).getByRole("link", { name: "Appearance" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByRole("complementary", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Account" })).toBeNull();
  });

  it("puts the open section's name in the page bar", async () => {
    renderShell("owner", "/settings/appearance");

    expect(await screen.findByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("adds the Code group when a coding agent is set up", async () => {
    api.get("/code/status", () => ({ harnesses: [{ id: "claude", name: "Claude Code" }] }));
    renderShell("owner", "/settings/appearance");

    const nav = await sections();
    await within(nav).findByRole("link", { name: "Projects" });
    expect(groupLinks(nav).at(-1)).toEqual({
      label: "Code",
      links: [
        ["Projects", "/settings/projects"],
        ["GitHub", "/settings/github"],
      ],
    });
  });

  it("stays in place on the library pages", async () => {
    renderShell("owner", "/skills");

    const nav = await sections();
    const skills = await within(nav).findByRole("link", { name: "Skills" });
    expect(skills.getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("where").textContent).toBe("/skills");
  });

  it("goes back to the app, where the app sidebar returns", async () => {
    renderShell("owner", "/settings/appearance");
    await sections();

    await userEvent.click(screen.getByRole("link", { name: "Back" }));

    expect(await screen.findByRole("navigation", { name: "Primary" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe("/");
  });

  it("shows a guest only their own sections", async () => {
    renderShell("guest", "/settings/models");

    expect(await screen.findByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
    expect(groupLinks(await sections())).toEqual([
      {
        label: "You",
        links: [
          ["Appearance", "/settings/appearance"],
          ["Security", "/settings/security"],
        ],
      },
    ]);
  });

  it("sends an unknown section to the first one", async () => {
    api.get("/auth/me", () => ({ user: null }));
    renderShell("owner", "/settings/nope");

    expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeTruthy();
  });
});
