import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { TaskCode } from "@/pages/tasks/TaskCode";
import { useCodeStore } from "@/store/code";
import type { HarnessInfo, ThreadSummary } from "@/lib/code/api";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const t3code: HarnessInfo = {
  id: "t3code",
  kind: "t3code",
  label: "T3 Code",
  status: { state: "connected" },
  capabilities: NO_CAPABILITIES,
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

const thread = (overrides: Partial<ThreadSummary>): ThreadSummary =>
  ({
    id: "t3code:42",
    instanceId: "t3code",
    nativeId: "42",
    title: "Rework billing",
    status: "idle",
    updatedAt: "2026-10-01T00:00:00.000Z",
    cursor: 0,
    ...overrides,
  }) as ThreadSummary;

function mount() {
  return render(
    <AppQueryProvider>
      <MemoryRouter>
        <GrootUIProvider>
          <TaskCode threadId="t3code:42" />
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

describe("a task's code", () => {
  let api: ReturnType<typeof fakeApi>;

  beforeEach(() => {
    api = fakeApi();
  });

  it("names the engine that runs it and links to the same thread there", async () => {
    useCodeStore.setState({
      harnesses: [t3code],
      statuses: {},
      threads: [thread({ externalUrl: "https://t3.example/threads/42" })],
    });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("Runs in T3 Code")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    const link = await screen.findByRole("menuitem", { name: "Open in T3 Code" });
    expect(link).toHaveAttribute("href", "https://t3.example/threads/42");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("has no outside link for code that runs on this server", async () => {
    useCodeStore.setState({ harnesses: [t3code], statuses: {}, threads: [thread({})] });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("Runs in T3 Code")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(await screen.findByRole("menuitem", { name: "Archive thread" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Open in T3 Code" })).toBeNull();
  });

  it("archives the thread from its menu", async () => {
    api.post("/code/threads/:id/archive", () => ({ moved: [] }));
    useCodeStore.setState({ harnesses: [t3code], statuses: {}, threads: [thread({})] });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Archive thread" }));

    await waitFor(() =>
      expect(api.sent("POST", "/code/threads/t3code%3A42/archive").map((r) => r.body)).toEqual([
        { archived: true },
      ]),
    );
  });

  it("docks the changes beside a project thread's work, with what changed on its button", async () => {
    api.get("/code/projects", () => [{ id: "p1", name: "web", baseBranch: "main" }]);
    api.get("/code/threads/:id/review/files", () => [
      {
        path: "src/a.ts",
        status: "modified",
        additions: 3,
        deletions: 1,
        isGenerated: false,
        hash: "h",
        viewed: false,
      },
    ]);
    api.get("/code/threads/:id/checkpoints", () => []);
    api.get("/code/threads/:id/pr", () => ({
      project: null,
      branch: "ta/fix",
      ahead: 0,
      uncommitted: 0,
      landed: null,
      earlier: [],
      active: null,
    }));
    useCodeStore.setState({
      harnesses: [t3code],
      statuses: {},
      threads: [thread({ projectId: "p1", branch: "ta/fix" })],
    });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("web · ta/fix")).toBeInTheDocument();
    const diff = screen.getByRole("button", { name: /^Diff/ });
    await waitFor(() => expect(diff).toHaveTextContent("+3 -1"));
    expect(screen.queryByRole("tablist", { name: "Code views" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Pull request" }));
    expect(screen.getByRole("tab", { name: "Pull request" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByText("Not in a project")).toBeInTheDocument();
    expect(diff).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(screen.queryByRole("tablist", { name: "Code views" })).toBeNull();
  });

  it("opens the thread's worktree in an editor from its toolbar", async () => {
    useCodeStore.setState({
      harnesses: [t3code],
      statuses: {},
      threads: [thread({ cwd: "/home/dev/worktrees/billing" })],
    });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Open in editor" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "Cursor" })).toBeInTheDocument();
  });
});
