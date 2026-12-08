/**
 * @vitest-environment jsdom
 *
 * The chat's two live-view panels (`BrowserPanel`, `ComputerPanel`): each reset's confirm and toast, each failed open's toast, handing the computer back, and the poll's cadence. noVNC is faked.
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { GrootUIProvider } from "@groot/ui";
import { BrowserPanel } from "@/components/BrowserPanel";
import { ComputerPanel } from "@/components/ComputerPanel";
import type { Bot } from "../../../apps/web/src/shared/api/bots";
import type { BrowserStatus, ComputerStatus } from "../../../apps/web/src/shared/api/live";
import { createRfb } from "@/lib/novnc";
import { ApiFailure } from "../fakes/api";
import { browserBackend, computerBackend } from "./live-backend";
import { AppQueryProvider } from "../query-provider";

const fakes = vi.hoisted(() => ({ rfbs: [] as EventTarget[] }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }));
vi.mock("@/lib/novnc", () => ({
  createRfb: vi.fn(async () => {
    const rfb = Object.assign(new EventTarget(), {
      viewOnly: true,
      focus: vi.fn(),
      disconnect: vi.fn(),
      sendKey: vi.fn(),
      clipboardPasteFrom: vi.fn(),
    });
    fakes.rfbs.push(rfb);
    return rfb;
  }),
}));

const bot = { id: "b1", name: "Surfer", conversationId: "1" } as unknown as Bot;

const browser = (s: Partial<BrowserStatus> = {}): BrowserStatus => ({
  active: true,
  profile: "shared",
  url: "https://example.com/",
  driver: "agent",
  mode: "vnc",
  scale: 2,
  starting: false,
  phase: null,
  error: null,
  ...s,
});
const browserClosed = (s: Partial<BrowserStatus> = {}) =>
  browser({ active: false, driver: null, mode: null, url: null, ...s });

const computer = (s: Partial<ComputerStatus> = {}): ComputerStatus => ({
  configured: true,
  setupHint: null,
  active: true,
  profile: "shared",
  driver: "agent",
  width: 1280,
  height: 800,
  takeover: null,
  starting: false,
  phase: null,
  error: null,
  ...s,
});
const computerOff = (s: Partial<ComputerStatus> = {}) =>
  computer({ active: false, driver: null, ...s });

function mockBrowser(status: BrowserStatus | Promise<BrowserStatus>) {
  const live = browserBackend(status);
  live.api.post(`${live.base}/driver`, (request) => request.body);
  return live;
}

function mockComputer(status: ComputerStatus | Promise<ComputerStatus>) {
  const live = computerBackend(status);
  live.api.post(`${live.base}/driver`, (request) => request.body);
  return live;
}

const tabs = (
  <div role="tablist" aria-label="Live view">
    <button type="button" role="tab" aria-selected>
      Browser
    </button>
  </div>
);

function mount(which: "browser" | "computer", withTabs = false) {
  const Panel = which === "browser" ? BrowserPanel : ComputerPanel;
  return render(
    <AppQueryProvider>
      <MemoryRouter>
        <GrootUIProvider>
          <Panel bot={bot} onClose={vi.fn()} tabs={withTabs ? tabs : undefined} />
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

const viewerCreated = () =>
  waitFor(() => expect(fakes.rfbs.length).toBeGreaterThan(0), { timeout: 4000 });

const connect = async () => {
  await viewerCreated();
  act(() => {
    fakes.rfbs[fakes.rfbs.length - 1]!.dispatchEvent(new Event("connect"));
  });
  await screen.findByTestId(/-driver$/);
};

beforeEach(() => {
  fakes.rfbs.length = 0;
  vi.mocked(createRfb).mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(toast.success).mockClear();
  window.localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the panels' actions", () => {
  const user = () => userEvent.setup({ pointerEventsCheck: 0 });

  for (const profile of ["shared", "own"] as const) {
    it(`resets the browser (${profile})`, async () => {
      const api = mockBrowser(browser({ profile }));
      mount("browser");
      await connect();
      await user().click(screen.getByTestId("browser-reset"));
      await screen.findByRole("alertdialog");
      await user().click(screen.getByRole("button", { name: "Reset" }));
      await waitFor(() => expect(api.resets()).not.toHaveLength(0));
      await screen.findByText("No browser is open.");
    });

    it(`resets the computer (${profile})`, async () => {
      const api = mockComputer(computer({ profile }));
      mount("computer");
      await connect();
      await user().click(screen.getByTestId("computer-reset"));
      await screen.findByRole("alertdialog");
      await user().click(screen.getByRole("button", { name: "Reset" }));
      await waitFor(() => expect(api.resets()).not.toHaveLength(0));
      await screen.findByText("The computer is off.");
    });
  }

  it("says when the browser could not be opened", async () => {
    const api = mockBrowser(browserClosed());
    api.api.post(`${api.base}/start`, () => {
      throw new ApiFailure(502, "");
    });
    mount("browser");
    await user().click(await screen.findByTestId("browser-open"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to open the browser"));
  });

  it("says when the computer could not be opened", async () => {
    const api = mockComputer(computerOff());
    api.api.post(`${api.base}/start`, () => {
      throw new ApiFailure(502, "");
    });
    mount("computer");
    await user().click(await screen.findByTestId("computer-open"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Failed to open the computer"));
  });

  it("hands the computer back with I'm done, answering the request at once", async () => {
    const api = mockComputer(computer({ driver: "human", takeover: "Sign in" }));
    mount("computer");
    await connect();
    await user().click(screen.getByRole("button", { name: "I'm done" }));
    await waitFor(() => expect(api.drivers()).toContain("agent"));
    expect(screen.getByRole("button", { name: "I'm done" })).toHaveAttribute(
      "title",
      "Hand the computer back to Surfer",
    );
  });
});

describe("the panels' poll", () => {
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  });

  it("polls the browser every 1.5s while it starts, then every 3s", async () => {
    const api = mockBrowser(browserClosed({ starting: true, phase: "starting" }));
    mount("browser");
    await pass(0);
    expect(screen.getByText("Starting the browser")).toBeInTheDocument();
    expect(api.statuses()).toHaveLength(1);
    api.set(browserClosed());
    await pass(1500);
    expect(api.statuses()).toHaveLength(2);
    await pass(1500);
    expect(api.statuses()).toHaveLength(2);
    await pass(1500);
    expect(api.statuses()).toHaveLength(3);
  });

  it("polls the computer every 1.5s while it starts, then every 3s", async () => {
    const api = mockComputer(computerOff({ starting: true, phase: "starting" }));
    mount("computer");
    await pass(0);
    expect(screen.getByText("Starting the computer")).toBeInTheDocument();
    expect(api.statuses()).toHaveLength(1);
    api.set(computerOff());
    await pass(1500);
    expect(api.statuses()).toHaveLength(2);
    await pass(1500);
    expect(api.statuses()).toHaveLength(2);
    await pass(1500);
    expect(api.statuses()).toHaveLength(3);
  });
});
