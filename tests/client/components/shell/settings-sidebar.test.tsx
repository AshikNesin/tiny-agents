import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { AppShell } from "@/components/shell/AppShell";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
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
  useUiStore.setState({ settingsReturn: "/" });
  api = fakeApi();
  api.get("/bots", () => []);
  api.get("/models", () => ({ models: [], defaultModelId: null }));
  api.get("/options", () => ({ options: [] }));
  useBotsStore.setState({ bots: [] });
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
          ["Notifications", "/settings/notifications"],
        ],
      },
      {
        label: "Bots",
        links: [
          ["Models", "/settings/models"],
          ["People", "/settings/people"],
          ["Browser", "/settings/browser"],
          ["Sandbox", "/settings/sandbox"],
          ["Skills", "/skills"],
          ["Memory", "/memory"],
          ["Connections", "/connections"],
          ["Vault", "/vault"],
        ],
      },
      {
        label: "System",
        links: [
          ["Features", "/settings/features"],
          ["Use from other apps", "/settings/mcp"],
          ["Plugins", "/settings/plugins"],
          ["Self-heal", "/settings/self-heal"],
          ["Server", "/settings/server"],
        ],
      },
    ]);
    await waitFor(() =>
      expect(within(nav).getByRole("link", { name: "Account" }).getAttribute("aria-current")).toBe(
        "page",
      ),
    );
    expect(screen.getByRole("complementary", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Account" })).toBeNull();
  });

  it("puts the open section's name in the page bar", async () => {
    renderShell("owner", "/settings/backup");

    expect(await screen.findByRole("heading", { level: 1, name: "Server" })).toBeTruthy();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("omits folded and retired sections from the sidebar", async () => {
    renderShell("owner", "/settings/appearance");

    const nav = await sections();
    const apps = await within(nav).findByRole("link", { name: "Use from other apps" });
    expect(apps.getAttribute("href")).toBe("/settings/mcp");
    expect(groupLinks(nav).map((group) => group.label)).toEqual(["You", "Bots", "System"]);
    expect(within(nav).queryByRole("link", { name: "T3 Code" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Observability" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Projects" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "GitHub" })).toBeNull();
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

    expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeTruthy();
    expect(groupLinks(await sections())).toEqual([
      { label: "You", links: [["Account", "/settings/account"]] },
    ]);
  });

  it("lists the sections on a phone instead of opening the first one", async () => {
    renderShell("owner", "/settings");

    const list = await screen.findByRole("navigation", { name: "All settings" });
    expect(within(list).getByRole("link", { name: "Server" }).getAttribute("href")).toBe(
      "/settings/server",
    );
    expect(screen.queryByRole("heading", { level: 1, name: "Account" })).toBeNull();
  });

  it("sends an unknown section to the first one", async () => {
    api.get("/auth/me", () => ({ user: null }));
    renderShell("owner", "/settings/nope");

    expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeTruthy();
  });

  it("puts focus on the open section, moves between sections with the arrows, and leaves on Esc", async () => {
    renderShell("owner", "/artifacts");
    const user = userEvent.setup();
    expect((await screen.findByTestId("where")).textContent).toBe("/artifacts");

    await user.keyboard("{Control>},{/Control}");
    const nav = await sections();
    const account = await within(nav).findByRole("link", { name: "Account" });
    await waitFor(() => expect(document.activeElement).toBe(account));

    await user.keyboard("{ArrowDown}");
    expect(await screen.findByRole("heading", { level: 1, name: "Notifications" })).toBeTruthy();
    expect(document.activeElement).toBe(within(nav).getByRole("link", { name: "Notifications" }));

    await user.keyboard("{Escape}");
    expect((await screen.findByTestId("where")).textContent).toBe("/artifacts");
  });
});
