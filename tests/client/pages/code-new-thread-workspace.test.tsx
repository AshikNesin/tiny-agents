/**
 * @vitest-environment jsdom
 */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { NewThread } from "@/pages/code/NewThread";
import type { HarnessInfo } from "@/lib/code/api";
import type { ProjectView } from "../../../apps/web/src/shared/api/code";
import { NO_CAPABILITIES } from "../../../packages/code/src/contracts/capabilities";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const harness = (id: string, label: string, extra: Partial<HarnessInfo> = {}) =>
  ({
    id,
    kind: id,
    label,
    status: { state: "ready" },
    capabilities: NO_CAPABILITIES,
    commands: [],
    ssh: null,
    ...extra,
  }) as unknown as HarnessInfo;

const project = {
  id: "p1",
  name: "web",
  repo: { owner: "acme", name: "web" },
  defaultInstanceId: "pi",
  defaultModel: null,
} as unknown as ProjectView;

const composer = (harnesses: HarnessInfo[]) => (
  <AppQueryProvider>
    <MemoryRouter>
      <NewThread focused={false} projects={[project]} harnesses={harnesses} />
    </MemoryRouter>
  </AppQueryProvider>
);

beforeEach(() => window.localStorage.clear());

describe("Code new thread, where it works", () => {
  it("starts the thread in the project's checkout when that is picked, and remembers it", async () => {
    const api = fakeApi();
    api.post("/code/threads", () => ({ threadId: "t1" }));
    const user = userEvent.setup();
    const { unmount } = render(composer([harness("pi", "Native")]));

    await user.click(screen.getByRole("button", { name: "Where it works" }));
    await user.click(await screen.findByText("Current checkout"));
    await user.type(screen.getByTestId("code-new-message"), "fix it{Enter}");

    await waitFor(() => expect(api.sent("POST", "/code/threads")).toHaveLength(1));
    expect(api.sent("POST", "/code/threads")[0]!.body).toEqual({
      projectId: "p1",
      instanceId: "pi",
      message: "fix it",
      workspace: "checkout",
    });
    unmount();
    render(composer([harness("pi", "Native")]));
    expect(screen.getByRole("button", { name: "Where it works" })).toHaveTextContent(
      "Current checkout",
    );
  });

  it("offers no choice for an agent that works on its own machine", () => {
    fakeApi();
    window.localStorage.setItem("tiny-agents:code-workspace", "checkout");
    render(
      composer([
        harness("worker", "Worker", {
          binding: {
            label: "Workspace",
            hint: "",
            placeholder: null,
            settings: [],
            suggests: false,
            signIn: false,
          },
        }),
      ]),
    );

    expect(screen.queryByRole("button", { name: "Where it works" })).toBeNull();
  });
});
