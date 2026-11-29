import React from "react";
import { fireEvent, render as renderBare, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { useCodeStore } from "@/store/code";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import type { BotListEntry } from "../../../../apps/web/src/shared/api/bots";
import type { HarnessInfo, ThreadSummary } from "@/lib/code/api";
import { AppQueryProvider } from "../../query-provider";
import { fakeApi } from "../../fakes/api";
import { signedInAs, ViewerProbe, viewerShown } from "../../fakes/viewer";

const render = (ui: Parameters<typeof renderBare>[0]) =>
  renderBare(ui, { wrapper: AppQueryProvider });

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
}));

const agent: HarnessInfo = {
  id: "demo",
  kind: "demo",
  label: "Demo agent",
  status: { state: "connected" },
  capabilities: NO_CAPABILITIES,
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

const thread = (nativeId: string, extra: Partial<ThreadSummary> = {}): ThreadSummary => ({
  id: nativeId,
  projectId: "p1",
  instanceId: "demo",
  kind: "demo",
  nativeId,
  title: `Thread ${nativeId}`,
  cwd: null,
  model: null,
  parentId: null,
  createdAt: "2026-11-05T00:00:00Z",
  updatedAt: "2026-11-05T00:00:00Z",
  working: false,
  archived: false,
  cursor: 1,
  ...extra,
});

const bot = (id: string, name: string, extra: Partial<BotListEntry> = {}): BotListEntry => ({
  id,
  conversationId: `c-${id}`,
  name,
  description: "",
  modelId: "m",
  lastMessagePreview: null,
  lastActivityAt: "2026-11-05T00:00:00.000Z",
  lastReadAt: null,
  unread: false,
  replying: false,
  approvals: 0,
  questions: 0,
  pinnedAt: null,
  projectId: null,
  ...extra,
});

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

async function renderSidebar(role: "owner" | "guest" = "owner") {
  signedInAs(fakeApi(), role);
  render(
    <ConfirmProvider>
      <MemoryRouter initialEntries={["/chats"]}>
        <Where />
        <ViewerProbe />
        <Routes>
          <Route path="*" element={<AppSidebar />} />
        </Routes>
      </MemoryRouter>
    </ConfirmProvider>,
  );
  await viewerShown(role);
}

beforeEach(() => {
  useBotsStore.setState({ bots: [] });
  useCodeStore.setState({
    harnesses: [agent],
    statuses: {},
    threads: [
      thread("merged", { status: { group: "done", reason: "merged" } }),
      thread("fix", {
        working: true,
        status: { group: "working", reason: null },
        startedBy: { botId: "b1", name: "Ada", project: false },
      }),
      thread("asks", { status: { group: "needs-you", reason: "asks you" } }),
      thread("lead", {
        working: true,
        status: { group: "working", reason: null },
        startedBy: { botId: "b2", name: "web", project: true },
      }),
    ],
  });
});
afterEach(() => {
  useUiStore.setState({ foldedSections: [] });
  window.localStorage.clear();
});

describe("the sidebar's Active section", () => {
  it("lists bots and threads together: what needs you first, then what is working", async () => {
    useBotsStore.setState({
      bots: [
        bot("b1", "Ada", { approvals: 2, lastActivityAt: "2026-11-06T00:00:00.000Z" }),
        bot("b3", "Bob", { replying: true, lastActivityAt: "2026-11-04T00:00:00.000Z" }),
        bot("b4", "Cy"),
      ],
    });
    await renderSidebar();
    const section = within(screen.getByRole("region", { name: "Active" }));
    expect(
      within(section.getByRole("list", { name: "Needs you" }))
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Ada2", "Thread asksasks you"]);
    expect(
      within(section.getByRole("list", { name: "Working" }))
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([
      "Thread fix, started by AdaYesterday",
      "Thread lead, started by web chatYesterday",
      "Bob",
    ]);
    expect(section.getByLabelText("2 awaiting approval")).toBeInTheDocument();
    expect(section.getByRole("status", { name: "Replying" })).toBeInTheDocument();
    const bots = within(screen.getByRole("region", { name: "Bots" }));
    expect(bots.getAllByRole("link").map((link) => link.textContent)).toEqual(["Cy"]);
  });

  it("comes first, then idle project chats in Projects, then Bots, and there is no Threads section", async () => {
    useBotsStore.setState({
      bots: [bot("b1", "Ada"), bot("b2", "web", { projectId: "p1" })],
    });
    await renderSidebar();
    const regions = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
    expect(regions).toEqual(["Active", "Projects", "Bots"]);
    const projects = within(screen.getByRole("region", { name: "Projects" }));
    const avatar = projects.getByRole("link", { name: "web" }).querySelector("img");
    expect(avatar?.getAttribute("src")).toBe("https://api.dicebear.com/10.x/gaze/svg?seed=web");
    fireEvent.click(projects.getByRole("link", { name: "web" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/chats/b2");
    const bots = within(screen.getByRole("region", { name: "Bots" }));
    expect(bots.queryByText("web")).toBeNull();
    expect(bots.getByText("Ada")).toBeVisible();
  });

  it("moves a project chat that needs you from Projects into Active", async () => {
    useCodeStore.setState({ threads: [] });
    useBotsStore.setState({
      bots: [
        bot("b2", "web", { projectId: "p1", questions: 1 }),
        bot("b5", "api", { projectId: "p2" }),
      ],
    });
    await renderSidebar();
    const active = within(screen.getByRole("region", { name: "Active" }));
    expect(active.getByRole("link", { name: "web, 1 question for you" })).toHaveAttribute(
      "href",
      "/chats/b2",
    );
    const projects = within(screen.getByRole("region", { name: "Projects" }));
    expect(projects.getAllByRole("link").map((link) => link.textContent)).toEqual(["api"]);
  });

  it("shows eight rows across bots and threads, and More shows the rest", async () => {
    useBotsStore.setState({
      bots: [1, 2, 3].map((i) => bot(`w${i}`, `Busy ${i}`, { replying: true })),
    });
    useCodeStore.setState({
      threads: Array.from({ length: 7 }, (_, i) =>
        thread(`t${i}`, { working: true, status: { group: "working", reason: null } }),
      ),
    });
    await renderSidebar();
    const section = within(screen.getByRole("region", { name: "Active" }));
    const rows = () => section.getAllByRole("link", { name: /Thread t|Busy/ });
    expect(rows()).toHaveLength(8);
    fireEvent.click(section.getByRole("button", { name: "More (2)" }));
    expect(rows()).toHaveLength(10);
  });

  it("folds and unfolds from its heading", async () => {
    await renderSidebar();
    const section = within(screen.getByRole("region", { name: "Active" }));
    const heading = section.getByRole("button", { name: "Active" });
    fireEvent.click(heading);
    expect(heading).toHaveAttribute("aria-expanded", "false");
    expect(section.queryByRole("link", { name: /Thread fix/ })).toBeNull();
    fireEvent.click(heading);
    expect(section.getByRole("link", { name: /Thread fix/ })).toBeVisible();
  });

  it("opens a thread in Code, and All threads opens the Code list", async () => {
    await renderSidebar();
    const section = within(screen.getByRole("region", { name: "Active" }));
    fireEvent.click(section.getByRole("link", { name: /Thread fix/ }));
    expect(screen.getByTestId("where")).toHaveTextContent("/code/t/fix");
    fireEvent.click(section.getByRole("link", { name: "All threads" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/code$/);
  });

  it("is gone when nothing needs you or works", async () => {
    useCodeStore.setState({ threads: [thread("merged")] });
    useBotsStore.setState({ bots: [bot("b1", "Ada")] });
    await renderSidebar();
    expect(screen.queryByRole("region", { name: "Active" })).toBeNull();
  });

  it("shows a guest their bots only, with no threads or link to Code", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Ada", { questions: 1 })] });
    await renderSidebar("guest");
    const section = within(screen.getByRole("region", { name: "Active" }));
    expect(section.getAllByRole("link").map((link) => link.textContent)).toEqual(["Ada1"]);
  });

  it("lists bots only when no coding agent is connected", async () => {
    useCodeStore.setState({ harnesses: [] });
    useBotsStore.setState({ bots: [bot("b1", "Ada", { replying: true })] });
    await renderSidebar();
    const section = within(screen.getByRole("region", { name: "Active" }));
    expect(section.getAllByRole("link").map((link) => link.textContent)).toEqual(["Ada"]);
  });
});
