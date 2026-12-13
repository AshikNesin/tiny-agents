import React from "react";
import { render, screen, within } from "@testing-library/react";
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
  beforeEach(() => {
    fakeApi();
  });

  it("names the engine that runs it and links to the same thread there", async () => {
    useCodeStore.setState({
      harnesses: [t3code],
      statuses: {},
      threads: [thread({ externalUrl: "https://t3.example/threads/42" })],
    });
    mount();

    expect(await screen.findByText("Runs in T3 Code")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open in T3 Code" });
    expect(link).toHaveAttribute("href", "https://t3.example/threads/42");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("has no outside link for code that runs on this server", async () => {
    useCodeStore.setState({ harnesses: [t3code], statuses: {}, threads: [thread({})] });
    mount();

    expect(await screen.findByText("Runs in T3 Code")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open in T3 Code" })).toBeNull();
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
