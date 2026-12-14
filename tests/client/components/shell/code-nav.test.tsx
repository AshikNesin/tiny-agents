import React from "react";
import { act, fireEvent, render as renderBare, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { APP_NAV } from "@/components/shell/nav";
import { useCodeStore } from "@/store/code";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import { sidebarCommand } from "@/components/shell/sidebar-command";
import type { HarnessInfo } from "@/lib/code/api";
import type { ProjectView } from "../../../../apps/web/src/shared/api/code";
import { fakeApi } from "../../fakes/api";
import { AppQueryProvider } from "../../query-provider";
import { signedInAs } from "../../fakes/viewer";

const render = (ui: Parameters<typeof renderBare>[0]) =>
  renderBare(ui, { wrapper: AppQueryProvider });

const shelley: HarnessInfo = {
  id: "shelley",
  kind: "shelley",
  label: "Shelley",
  status: { state: "connected" },
  capabilities: NO_CAPABILITIES,
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

function renderAt(path: string) {
  return render(
    <ConfirmProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/chats/*" element={<AppSidebar />} />
          <Route path="/tasks" element={<AppSidebar />} />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>,
  );
}

const primary = () => within(screen.getByRole("navigation", { name: "Primary" }));

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
  api.get("/code/projects", (): ProjectView[] => []);
  useCodeStore.setState({ harnesses: [shelley], statuses: {}, threads: [] });
  useBotsStore.setState({ bots: [] });
});
afterEach(() => window.localStorage.clear());

describe("the app's navigation without the Code app", () => {
  it("has no Code entry in the main rows, even with a coding agent connected", async () => {
    renderAt("/chats");
    await primary().findByRole("link", { name: "Artifacts" });
    expect(
      primary()
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Home", "Artifacts"]);
    expect(screen.queryByRole("link", { name: "Code" })).toBeNull();
  });

  it("leaves Code out of the app's nav list, which the command palette reads", () => {
    expect(APP_NAV.map((item) => item.to)).not.toContain("/code");
  });

  it("lists Search as a chat nav row that opens the command palette", async () => {
    useCommandPaletteStore.setState({ open: false });
    renderAt("/chats");
    const nav = within(screen.getByRole("navigation", { name: "Primary" }));
    expect(nav.getByRole("button", { name: /^Search/ })).toHaveTextContent(/^Search(⌘K|Ctrl K)$/);
    await userEvent.click(nav.getByRole("button", { name: /^Search/ }));
    expect(useCommandPaletteStore.getState().open).toBe(true);
  });

  it("hides the whole sidebar with ⌘B, leaving no icon rail, and brings it back", () => {
    useUiStore.setState({ collapsed: false });
    renderAt("/chats");
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(sidebar).not.toHaveClass("md:hidden");
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(useUiStore.getState().collapsed).toBe(true);
    expect(sidebar).toHaveClass("md:hidden");
    expect(screen.queryByRole("button", { name: /(Expand|Collapse) sidebar/ })).toBeNull();
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(useUiStore.getState().collapsed).toBe(false);
    expect(sidebar).not.toHaveClass("md:hidden");
  });

  it("hides the sidebar from its own Hide sidebar button", async () => {
    useUiStore.setState({ collapsed: false });
    renderAt("/chats");
    await userEvent.click(screen.getByRole("button", { name: "Hide sidebar" }));
    expect(useUiStore.getState().collapsed).toBe(true);
  });

  it("folds the chat sidebar from the command palette's Toggle sidebar", () => {
    useUiStore.setState({ collapsed: false });
    const command = sidebarCommand();
    expect(command.label).toBe("Toggle sidebar");
    act(() => command.onSelect());
    expect(useUiStore.getState().collapsed).toBe(true);
  });
});

describe("Home's count of what needs you", () => {
  it("reads as one task that needs you", async () => {
    api.get("/tasks", () => [
      {
        id: "t1",
        title: "Book my flight",
        description: "",
        status: "in_progress",
        priority: "medium",
        dueAt: null,
        completedAt: null,
        createdAt: "2026-10-01T00:00:00.000Z",
        updatedAt: "2026-10-01T00:00:00.000Z",
        bot: { id: "b1", name: "Travel" },
        conversationId: "7",
        origin: "you",
        state: "needs_you",
        result: null,
        trouble: "It could not start",
        waitingFor: null,
        closeProposed: false,
        codeEngine: "auto",
        waits: { approvals: 0, questions: 0 },
        code: [],
      },
    ]);
    renderAt("/tasks");

    expect(await primary().findByLabelText("1 needs you")).toHaveTextContent("1");
  });
});
