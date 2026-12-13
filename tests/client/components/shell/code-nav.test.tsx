import React from "react";
import { act, fireEvent, render as renderBare, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { CodeWorkspace } from "@/pages/code/Workspace";
import { useCodeStore } from "@/store/code";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import { sidebarCommand } from "@/components/shell/sidebar-command";
import type { HarnessInfo } from "@/lib/code/api";
import type { ProjectView } from "../../../../apps/web/src/shared/api/code";
import type {
  InboxPullView,
  PullReviewView,
  ReviewInboxSettings,
} from "../../../../apps/web/src/shared/api/reviews";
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

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Account and navigation" }));
  return user;
}

function renderAt(path: string) {
  return render(
    <ConfirmProvider>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/chats/*" element={<AppSidebar />} />
          <Route path="/tasks" element={<AppSidebar />} />
          <Route path="/code/*" element={<CodeWorkspace />} />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>,
  );
}

const primary = () => within(screen.getByRole("navigation", { name: "Primary" }));

beforeEach(() => {
  const api = fakeApi();
  signedInAs(api, "owner");
  api.get("/code/projects", (): ProjectView[] => []);
  api.get("/code/reviews", (): PullReviewView[] => []);
  api.get("/code/reviews/inbox", (): InboxPullView[] => []);
  api.get("/code/reviews/settings", (): ReviewInboxSettings => ({
    repos: "all",
    direct: true,
    drafts: false,
    bots: false,
    mute: [],
    limit: 50,
  }));
  useCodeStore.setState({ harnesses: [shelley], statuses: {}, threads: [] });
  useBotsStore.setState({ bots: [] });
  useUiStore.setState({ lastPath: { chat: "/chats", code: "/code" } });
});
afterEach(() => window.localStorage.clear());

describe("moving between chats and Code", () => {
  it("keeps Code in the account menu, out of the main rows", async () => {
    renderAt("/chats");
    const sidebar = within(screen.getByRole("complementary", { name: "Sidebar" }));
    await primary().findByRole("link", { name: "Artifacts" });
    expect(
      primary()
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual(["Home", "Artifacts"]);
    expect(sidebar.queryByRole("link", { name: "Code" })).toBeNull();
    expect(screen.queryByText("Active")).toBeNull();

    await openMenu();

    expect(
      (await screen.findAllByRole("menuitem")).map((item) => item.textContent?.trim()),
    ).toEqual([
      "Log out",
      "Code",
      "Routines",
      "Skills",
      "Memory",
      "Traces",
      "Connections",
      "Vault",
      "Settings",
      "Send feedback",
    ]);
  });

  it("leads back from Code with one link that counts what waits on you in chats", () => {
    useBotsStore.setState({
      bots: [
        {
          id: "b1",
          conversationId: "c1",
          name: "Ada",
          description: "",
          modelId: "m",
          lastMessagePreview: null,
          lastActivityAt: "2026-11-05T00:00:00.000Z",
          lastReadAt: null,
          unread: false,
          replying: false,
          approvals: 2,
          questions: 0,
          pinnedAt: null,
          projectId: null,
        },
      ],
    });
    renderAt("/code");
    const back = screen.getByRole("link", { name: "Back to chats, 2 waiting on you" });
    expect(back).toHaveAttribute("href", "/chats");
    expect(back).toHaveTextContent("Chats2");
    expect(screen.queryByRole("navigation", { name: "Mode" })).toBeNull();
  });

  it("returns to the page each side was last on", async () => {
    useUiStore.setState({ lastPath: { chat: "/chats/b1", code: "/code/shelley%3Aabc" } });
    const { unmount } = renderAt("/code");
    expect(screen.getByRole("link", { name: "Back to chats" })).toHaveAttribute(
      "href",
      "/chats/b1",
    );
    unmount();
    renderAt("/tasks");
    const user = await openMenu();
    await user.click(await screen.findByRole("menuitem", { name: "Code" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/code/shelley%3Aabc");
  });

  it("has no Code entry when no coding agent is connected", async () => {
    useCodeStore.setState({ harnesses: [], statuses: {}, threads: null });
    renderAt("/chats");
    await openMenu();
    expect(await screen.findByRole("menuitem", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Code" })).toBeNull();
  });

  it("lists Search as a chat nav row that opens the command palette", async () => {
    useCommandPaletteStore.setState({ open: false });
    renderAt("/chats");
    const nav = within(screen.getByRole("navigation", { name: "Primary" }));
    expect(nav.getByRole("button", { name: "Search" })).toHaveTextContent(/^Search$/);
    await userEvent.click(nav.getByRole("button", { name: "Search" }));
    expect(useCommandPaletteStore.getState().open).toBe(true);
  });

  it("folds the chat sidebar to its rail with ⌘B, like the Code sidebar", () => {
    useUiStore.setState({ collapsed: false });
    renderAt("/chats");
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(useUiStore.getState().collapsed).toBe(true);
    expect(screen.queryByRole("button", { name: /(Expand|Collapse) sidebar/ })).toBeNull();
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(useUiStore.getState().collapsed).toBe(false);
  });

  it("folds the chat sidebar from the command palette's Toggle sidebar", () => {
    useUiStore.setState({ collapsed: false });
    const command = sidebarCommand("chat");
    expect(command.label).toBe("Toggle sidebar");
    act(() => command.onSelect());
    expect(useUiStore.getState().collapsed).toBe(true);
  });
});
