import React from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { ThreadView } from "@/pages/code/ThreadView";
import { useCodeStore } from "@/store/code";
import type { HarnessInfo, ThreadSnapshot, ThreadSummary } from "@/lib/code/api";
import { codeStreams } from "../../../apps/web/src/shared/api/code";
import { fakeApi } from "../fakes/api";
import { streamAt } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";
import { signedInAs } from "../fakes/viewer";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

const agent: HarnessInfo = {
  id: "demo",
  kind: "demo",
  label: "Demo agent",
  status: { state: "connected" },
  capabilities: {
    ...NO_CAPABILITIES,
    turns: { ...NO_CAPABILITIES.turns, interrupt: true, steer: true },
  },
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

const row: ThreadSummary = {
  id: "demo:a",
  projectId: "p1",
  instanceId: "demo",
  kind: "demo",
  nativeId: "a",
  title: "Fix the login",
  cwd: "/repo",
  model: null,
  parentId: null,
  createdAt: "2026-11-05T00:00:00Z",
  updatedAt: "2026-11-05T00:00:00Z",
  working: true,
  archived: false,
  cursor: 1,
};

const snapshot: ThreadSnapshot = {
  thread: row,
  items: [{ kind: "user", id: "u1", text: "Fix the login callback", attachments: [] }],
  settings: { model: null, effort: null, permissionMode: null },
  queued: [],
  jobs: [],
  children: [],
  context: { used: 0 },
  costUsd: 0,
};

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
  api.get("/code/threads/:id", () => snapshot);
  api.post("/code/threads/:id/seen", () => ({ seen: 1 }));
  api.post("/code/threads/:id/interrupt", () => ({ stopped: true }));
  useCodeStore.setState({ threads: [row], harnesses: [agent], statuses: {} });
});

const stops = () => api.sent("POST", "/code/threads/demo%3Aa/interrupt");

describe("Escape on a coding thread", () => {
  it("leaves the composer first, then stops the working agent", async () => {
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <MemoryRouter>
            <ThreadView id="demo:a" harness={agent} insert={null} />
          </MemoryRouter>
        </ConfirmProvider>
      </AppQueryProvider>,
    );
    act(() =>
      streamAt(codeStreams.threadEvents, { id: "demo:a" }).send({ type: "snapshot", snapshot }),
    );
    expect(await screen.findByText("Fix the login callback")).toBeInTheDocument();
    const user = userEvent.setup();

    const composer = screen.getByRole("textbox");
    await user.click(composer);
    await user.keyboard("{Escape}");
    expect(composer).not.toHaveFocus();
    expect(stops()).toHaveLength(0);

    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(stops()).toHaveLength(1));
  });
});
