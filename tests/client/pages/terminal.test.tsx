import React from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, beforeEach, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { TerminalPage } from "../../../apps/web/src/core-plugins/terminal/web/Terminal";
import { GrootUIProvider } from "@groot/ui/provider";
import type { TerminalHandle } from "../../../apps/web/src/core-plugins/terminal/web/xterm";
import type { TerminalConnection } from "@/lib/terminal-ws";
import type { Deleted } from "../../../apps/web/src/shared/api/common";
import type {
  TerminalList,
  TerminalSession,
} from "../../../apps/web/src/core-plugins/terminal/contract";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;
const sessionsAre = (list: TerminalList) => api.get("/terminal/sessions", () => list);
const closes = (name: string) =>
  api.sent("DELETE", `/terminal/sessions/${name}`).map((request) => request.query.get("force"));

const connections: {
  handlers: { onData: (bytes: Uint8Array) => void; onStateChange: (state: string) => void };
  connection: TerminalConnection;
}[] = [];

const createTerminalMock = vi.fn();

vi.mock("../../../apps/web/src/core-plugins/terminal/web/xterm", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../apps/web/src/core-plugins/terminal/web/xterm")
  >()),
  createTerminal: (...args: unknown[]) => createTerminalMock(...args),
}));

vi.mock("@/lib/terminal-ws", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/terminal-ws")>();
  return {
    ...original,
    connectTerminal: (
      name: string,
      handlers: { onData: (bytes: Uint8Array) => void; onStateChange: (state: string) => void },
    ) => {
      const connection: TerminalConnection = {
        sendInput: vi.fn(),
        sendResize: vi.fn(),
        written: vi.fn(),
        close: vi.fn(),
      };
      connections.push({ handlers, connection });
      return connection;
    },
  };
});

function fakeTerminal(): TerminalHandle {
  const unsubs = [vi.fn()];
  return {
    term: {
      attachCustomKeyEventHandler: vi.fn(),
      hasSelection: vi.fn(() => false),
      getSelection: vi.fn(() => ""),
      focus: vi.fn(),
    },
    cols: 80,
    rows: 24,
    write: vi.fn(),
    onData: vi.fn((_listener) => {
      unsubs.push(vi.fn());
      return () => undefined;
    }),
    onResize: vi.fn(() => () => undefined),
    paste: vi.fn(),
    hasSelection: vi.fn(() => false),
    copySelection: vi.fn(async () => false),
    selectAll: vi.fn(),
    reset: vi.fn(),
    setFontSize: vi.fn(),
    fit: vi.fn(() => null),
    proposeDimensions: vi.fn(() => null),
    setTheme: vi.fn(),
    focus: vi.fn(),
    dispose: vi.fn(),
  } as unknown as TerminalHandle;
}

const ready = (sessions: TerminalSession[]): TerminalList => ({
  status: { kind: "ready" },
  sessions,
});

const session = (n: number, process: string | null = null): TerminalSession => ({
  name: `ta-term-${n}`,
  process,
  attached: false,
  createdAt: "2025-01-01T00:00:00.000Z",
});

function mount() {
  return render(
    <React.StrictMode>
      <AppQueryProvider>
        <MemoryRouter>
          <GrootUIProvider>
            <TerminalPage />
          </GrootUIProvider>
        </MemoryRouter>
      </AppQueryProvider>
    </React.StrictMode>,
  );
}

async function findTab(n: number) {
  return await screen.findByTestId(`terminal-tab-ta-term-${n}`);
}

function sentBytes(connection: TerminalConnection): number[][] {
  return vi.mocked(connection.sendInput).mock.calls.map((call) => Array.from(call[0]!));
}

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  connections.length = 0;
  window.localStorage.clear();
  createTerminalMock.mockImplementation(async () => fakeTerminal());
  api = fakeApi();
  sessionsAre(ready([]));
  api.post("/terminal/sessions", () => session(1));
  api.delete("/terminal/sessions/:name", (): Deleted => ({ deleted: true }));
});

describe("Terminal page", () => {
  it("renders the unconfigured empty state", async () => {
    sessionsAre({ status: { kind: "unconfigured" }, sessions: [] });
    mount();
    expect(await screen.findByText("Sandbox not configured")).toBeTruthy();
    expect(
      screen.getByText("The terminal runs on the sandbox. Set it up in Sandbox settings."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Sandbox settings" })).toHaveAttribute(
      "href",
      "/settings/sandbox",
    );
    expect(screen.queryByTestId("terminal-new-tab")).toBeNull();
  });

  it("renders tmux-missing with the install command", async () => {
    sessionsAre({
      status: { kind: "tmux-missing", installCommand: "sudo apt install tmux" },
      sessions: [],
    });
    mount();
    expect(await screen.findByText(/tmux is not installed/)).toBeTruthy();
    expect(screen.getByText("sudo apt install tmux")).toBeTruthy();
  });

  it("renders unreachable as an error state with retry", async () => {
    sessionsAre({
      status: { kind: "unreachable", message: "SSH connection refused" },
      sessions: [],
    });
    mount();
    expect(await screen.findByText("Sandbox unreachable")).toBeTruthy();
    expect(screen.getByText("SSH connection refused")).toBeTruthy();
    expect(screen.getByTestId("terminal-retry")).toBeTruthy();
  });

  it("creates the first tab from the ready empty state", async () => {
    mount();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await screen.findByText("No tabs open");
    await user.click(screen.getByRole("button", { name: "Open your first tab" }));
    await waitFor(() => expect(api.sent("POST", "/terminal/sessions")).toHaveLength(1));
  });

  it("renders tabs from the list with the process suffix", async () => {
    sessionsAre(ready([session(1, "vim"), session(2)]));
    mount();
    const tab1 = await findTab(1);
    expect(within(tab1).getByText("1")).toBeTruthy();
    expect(within(tab1).getByText("vim")).toBeTruthy();
    const tab2 = screen.getByTestId("terminal-tab-ta-term-2");
    expect(within(tab2).queryByText("vim")).toBeNull();
    expect(within(tab2).getByText("2")).toBeTruthy();
  });

  it("shows the connecting dot until a view reports live", async () => {
    sessionsAre(ready([session(1)]));
    mount();
    await findTab(1);
    const dot = () => screen.getByTestId("terminal-tab-status-ta-term-1");
    expect(dot().getAttribute("data-state")).toBe("connecting");

    await waitFor(() => expect(connections.length).toBeGreaterThan(0));
    connections[0]!.handlers.onStateChange("live");
    await waitFor(() => expect(dot().getAttribute("data-state")).toBe("live"));
  });

  it("says it is connecting while the first list is in flight", async () => {
    let answer!: (value: TerminalList) => void;
    api.get("/terminal/sessions", () => new Promise<TerminalList>((resolve) => (answer = resolve)));
    mount();
    expect(await screen.findByText("Connecting to sandbox…")).toBeTruthy();
    expect(screen.queryByText("No tabs open")).toBeNull();
    await act(async () => answer(ready([])));
    expect(await screen.findByText("No tabs open")).toBeTruthy();
  });

  it("shows Connecting to sandbox in the pane until the first pty bytes", async () => {
    sessionsAre(ready([session(1)]));
    mount();
    expect(await screen.findByTestId("terminal-connecting-ta-term-1")).toBeTruthy();
    await waitFor(() => expect(connections.length).toBeGreaterThan(0));
    act(() => connections[0]!.handlers.onStateChange("live"));
    expect(screen.getByTestId("terminal-connecting-ta-term-1")).toBeTruthy();
    act(() => connections[0]!.handlers.onData(new Uint8Array([36, 32])));
    await waitFor(() => expect(screen.queryByTestId("terminal-connecting-ta-term-1")).toBeNull());
  });

  it("switches the active tab on click", async () => {
    sessionsAre(ready([session(1), session(2)]));
    mount();
    const tab1 = await findTab(1);
    await waitFor(() => expect(connections.length).toBe(2));
    connections[0]!.handlers.onStateChange("live");
    connections[1]!.handlers.onStateChange("live");
    await waitFor(() => expect(tab1.getAttribute("aria-selected")).toBe("true"));

    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(screen.getByTestId("terminal-tab-ta-term-2"));
    await waitFor(() =>
      expect(screen.getByTestId("terminal-tab-ta-term-2").getAttribute("aria-selected")).toBe(
        "true",
      ),
    );
    expect(screen.getByTestId("terminal-tab-ta-term-1").getAttribute("aria-selected")).toBe(
      "false",
    );
  });

  it("opens a new tab from the tab strip and switches to it", async () => {
    sessionsAre(ready([session(1)]));
    api.post("/terminal/sessions", () => {
      sessionsAre(ready([session(1), session(2)]));
      return session(2);
    });
    mount();
    const tabs = await screen.findByRole("tablist", { name: "Terminal tabs" });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(within(tabs.parentElement!).getByRole("button", { name: "New tab" }));
    await waitFor(() =>
      expect(within(tabs).getByRole("tab", { name: "2" })).toHaveAttribute("aria-selected", "true"),
    );
    expect(within(tabs).getByRole("tab", { name: "1" })).toHaveAttribute("aria-selected", "false");
    expect(within(tabs.parentElement!).getByRole("button", { name: "Close tab 2" })).toBeTruthy();
  });

  it("closes a tab on × without a dialog", async () => {
    sessionsAre(ready([session(1)]));
    mount();
    await findTab(1);
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(screen.getByTestId("terminal-close-ta-term-1"));
    await waitFor(() => expect(closes("ta-term-1")).toEqual([null]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("confirms with the process name and force-closes on 409", async () => {
    sessionsAre(ready([session(1, "vim")]));
    api.delete("/terminal/sessions/:name", ({ query }): Deleted => {
      if (query.get("force") === "1") return { deleted: true };
      throw new ApiFailure(409, "ta-term-1 is running vim.", "CONFLICT", { process: "vim" });
    });
    mount();
    await findTab(1);
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(screen.getByTestId("terminal-close-ta-term-1"));

    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText(/vim is running/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Force close" }));
    await waitFor(() => expect(closes("ta-term-1")).toEqual([null, "1"]));
  });

  it("falls forward to the first tab when the active one disappears", async () => {
    sessionsAre(ready([session(1), session(2)]));
    mount();
    await findTab(1);
    await waitFor(() => expect(connections.length).toBe(2));

    sessionsAre(ready([session(2)]));
    window.dispatchEvent(new Event("focus"));
    await waitFor(() =>
      expect(screen.getByTestId("terminal-tab-ta-term-2").getAttribute("aria-selected")).toBe(
        "true",
      ),
    );
  });
});

describe("Terminal keys panel", () => {
  async function mountLive(n = 1, keys: "shown" | "default" = "shown") {
    if (keys === "shown") window.localStorage.setItem("tiny-agents:terminal-keys", "1");
    sessionsAre(ready([session(n)]));
    mount();
    await findTab(n);
    await waitFor(() => expect(connections.length).toBe(1));
    return connections[0]!;
  }

  it("sends a key's bytes to the active view and focuses it", async () => {
    const { connection } = await mountLive();
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    await user.click(screen.getByTestId("terminal-key-esc"));
    await user.click(screen.getByTestId("terminal-key-arrow-up"));
    await user.click(screen.getByTestId("terminal-key-pgdn"));
    expect(sentBytes(connection)).toEqual([[0x1b], [0x1b, 0x5b, 0x41], [0x1b, 0x5b, 0x36, 0x7e]]);
  });

  it("composes ctrl with a letter and alt with any character", async () => {
    const { connection } = await mountLive();
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    await user.click(screen.getByTestId("terminal-key-ctrl"));
    expect(screen.getByTestId("terminal-key-ctrl").getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByTestId("terminal-key-tilde"));
    expect(sentBytes(connection)).toEqual([[0x7e]]);
    expect(screen.getByTestId("terminal-key-ctrl").getAttribute("aria-pressed")).toBe("false");

    await user.click(screen.getByTestId("terminal-key-alt"));
    await user.click(screen.getByTestId("terminal-key-tilde"));
    expect(sentBytes(connection)).toEqual([[0x7e], [0x1b, 0x7e]]);
  });

  it("ctrl composes the ctrl+letter combo on a ready-made control key", async () => {
    const { connection } = await mountLive();
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    await user.click(screen.getByTestId("terminal-key-ctrl"));
    await user.click(screen.getByTestId("terminal-key-ctrl-l"));
    expect(sentBytes(connection)).toEqual([[0x0c]]);
    expect(screen.getByTestId("terminal-key-ctrl").getAttribute("aria-pressed")).toBe("false");
  });

  async function liveTerminal(): Promise<TerminalHandle> {
    return (await createTerminalMock.mock.results.at(-1)!.value) as TerminalHandle;
  }

  function secureClipboard(clipboard: unknown) {
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  }

  it("pastes the clipboard into the active view as a (bracketed) paste", async () => {
    const { connection } = await mountLive();
    const terminal = await liveTerminal();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    secureClipboard({ readText: vi.fn().mockResolvedValue("ls\npwd") });

    await user.click(screen.getByTestId("terminal-key-paste"));
    await waitFor(() => expect(terminal.paste).toHaveBeenCalledWith("ls\npwd"));
    expect(sentBytes(connection)).toEqual([]);
  });

  it("points at the paste shortcut when the clipboard is refused", async () => {
    await mountLive();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    secureClipboard({ readText: vi.fn().mockRejectedValue(new Error("denied")) });

    await user.click(screen.getByTestId("terminal-key-paste"));
    expect(await screen.findByText(/Press (Ctrl\+V|⌘V) to paste/)).toBeTruthy();
    expect(screen.getByText(/blocked clipboard access/)).toBeTruthy();
  });

  it("explains plain-http pages, where the clipboard API does not exist", async () => {
    await mountLive();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });

    await user.click(screen.getByTestId("terminal-key-paste"));
    expect(await screen.findByText(/isn't served over https/)).toBeTruthy();
  });

  it("re-attaches into a clean terminal after a reconnect", async () => {
    const { handlers } = await mountLive();
    const terminal = await liveTerminal();
    act(() => handlers.onStateChange("live"));
    expect(terminal.reset).not.toHaveBeenCalled();
    act(() => handlers.onStateChange("reconnecting"));
    expect(await screen.findByTestId("terminal-reconnecting-ta-term-1")).toBeTruthy();
    act(() => handlers.onStateChange("live"));
    expect(terminal.reset).toHaveBeenCalledTimes(1);
  });

  it("steps the font size from the toolbar and remembers it", async () => {
    await mountLive();
    const terminal = await liveTerminal();
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    await user.click(screen.getByTestId("terminal-font-up"));
    await user.click(screen.getByTestId("terminal-font-up"));
    expect(screen.getByTestId("terminal-font-size").textContent).toBe("16");
    await waitFor(() => expect(terminal.setFontSize).toHaveBeenLastCalledWith(16));
    expect(window.localStorage.getItem("tiny-agents:terminal-font-size")).toBe("16");

    await user.click(screen.getByTestId("terminal-font-size"));
    expect(screen.getByTestId("terminal-font-size").textContent).toBe("14");
  });

  it("hides on the header toggle and remembers the choice", async () => {
    await mountLive();
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    await user.click(screen.getByTestId("terminal-keys-toggle"));
    expect(screen.queryByTestId("terminal-keys-panel")).toBeNull();
    expect(window.localStorage.getItem("tiny-agents:terminal-keys")).toBe("0");

    await user.click(screen.getByTestId("terminal-keys-toggle"));
    expect(screen.getByTestId("terminal-keys-panel")).toBeTruthy();
    expect(window.localStorage.getItem("tiny-agents:terminal-keys")).toBe("1");
  });

  it("stays out of the way on a wide screen until the header toggle asks for it", async () => {
    await mountLive(1, "default");
    expect(screen.queryByTestId("terminal-keys-panel")).toBeNull();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    await user.click(screen.getByRole("button", { name: "Show keys panel" }));
    expect(screen.getByRole("complementary", { name: "Terminal keys" })).toBeTruthy();
  });

  it("opens by itself on a phone-width screen", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 767px)" }));
    try {
      await mountLive(1, "default");
      expect(screen.getByTestId("terminal-keys-panel")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("renders no panel without an active tab", async () => {
    mount();
    await screen.findByText("No tabs open");
    expect(screen.queryByTestId("terminal-keys-panel")).toBeNull();
  });
});

describe("Terminal full screen", () => {
  it("enters via the Fullscreen API and exits with its events", async () => {
    sessionsAre(ready([session(1)]));
    mount();
    await findTab(1);
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const toggle = screen.getByTestId("terminal-fullscreen");
    expect(toggle.getAttribute("aria-label")).toBe("Full screen");

    const request = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn().mockResolvedValue(undefined);
    let fullscreenElement: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenElement,
    });
    Object.defineProperty(document, "exitFullscreen", { value: exit, configurable: true });
    const region = screen.getByTestId("terminal-region");
    Object.defineProperty(region, "requestFullscreen", { value: request, configurable: true });

    await user.click(toggle);
    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("terminal-fullscreen")).toBeNull();
    expect(
      within(screen.getByTestId("terminal-region")).getByRole("button", {
        name: "Exit full screen",
      }),
    ).toBeTruthy();

    fullscreenElement = region;
    await act(async () => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(screen.getByTestId("terminal-region").className).toContain("fixed");

    fullscreenElement = null;
    await act(async () => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(screen.getByTestId("terminal-region").className).not.toContain("fixed");
    expect(screen.getByTestId("terminal-fullscreen").getAttribute("aria-label")).toBe(
      "Full screen",
    );
    expect(screen.queryByTestId("terminal-exit-fullscreen")).toBeNull();
    expect(exit).not.toHaveBeenCalled();
  });

  it("selects the first tab in the same render that shows it", async () => {
    sessionsAre(ready([session(1)]));
    const unselected: string[] = [];
    const observer = new MutationObserver(() => {
      const tab = document.querySelector('[data-testid="terminal-tab-ta-term-1"]');
      if (tab && tab.getAttribute("aria-selected") !== "true") unselected.push("seen");
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    mount();
    await findTab(1);
    await waitFor(() => expect(screen.getByTestId("terminal-fullscreen")).toBeTruthy());
    observer.disconnect();
    expect(unselected).toEqual([]);
  });

  it("falls back to CSS full screen without the Fullscreen API", async () => {
    sessionsAre(ready([session(1)]));
    mount();
    await findTab(1);
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    await user.click(screen.getByTestId("terminal-fullscreen"));
    const region = screen.getByTestId("terminal-region");
    expect(region.className).toContain("fixed");
    await user.click(within(region).getByRole("button", { name: "Exit full screen" }));
    expect(screen.getByTestId("terminal-region").className).not.toContain("fixed");
    expect(screen.getByTestId("terminal-fullscreen").getAttribute("aria-label")).toBe(
      "Full screen",
    );
  });
});
