import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, matchRoutes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { appRoutes } from "../../../apps/web/src/client/App";
import { useCodeStore } from "@/store/code";
import type { HarnessInfo, ThreadSummary } from "@/lib/code/api";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import { signedInAs } from "../fakes/viewer";

const t3code: HarnessInfo = {
  id: "t3code",
  kind: "t3code",
  label: "T3 Code",
  status: { state: "connected" },
  capabilities: NO_CAPABILITIES,
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

const thread = {
  id: "t3code:42",
  instanceId: "t3code",
  nativeId: "42",
  title: "Rework billing",
  status: "idle",
  updatedAt: "2026-10-01T00:00:00.000Z",
  cursor: 0,
  cwd: null,
} as unknown as ThreadSummary;

function visit(url: string) {
  const leaf = matchRoutes(appRoutes, url)?.at(-1)?.route;
  if (!leaf?.path) throw new Error(`no route for ${url}`);
  render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={[url]}>
        <GrootUIProvider>
          <Routes>
            <Route path={leaf.path} element={leaf.element} />
            <Route path="/tasks" element={<p>Home page</p>} />
          </Routes>
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

beforeEach(() => {
  const api = fakeApi();
  signedInAs(api, "owner");
  api.get("/code/projects", () => []);
  useCodeStore.setState({ harnesses: [t3code], statuses: {}, threads: [thread] });
});

describe("a coding thread's own page", () => {
  it("shows the thread's title, its status and its code, with no Code sidebar", async () => {
    visit(`/code/t/${encodeURIComponent("t3code:42")}`);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Rework billing" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open menu" })).toBeInTheDocument();
    expect(screen.getByTestId("code-status")).toHaveTextContent("Done");
    expect(await screen.findByText("Runs in T3 Code")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Threads" })).toBeNull();
    expect(screen.queryByRole("button", { name: /New thread/ })).toBeNull();
  });

  it("says when the thread needs you", async () => {
    useCodeStore.setState({
      harnesses: [t3code],
      statuses: {},
      threads: [
        {
          ...thread,
          status: { group: "needs-you", reason: "Asked to run a command" },
        } as unknown as ThreadSummary,
      ],
    });
    visit(`/code/t/${encodeURIComponent("t3code:42")}`);

    expect(await screen.findByTestId("code-status")).toHaveTextContent("Needs you");
  });

  it("sends /code to Home", async () => {
    visit("/code");
    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });
});
