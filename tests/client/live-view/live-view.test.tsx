import { act, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createLiveView, type LiveViewState } from "@tiny-agents/live-view";
import { LiveView, type LiveViewHandle } from "@tiny-agents/live-view/react";

interface FakeRfb extends EventTarget {
  url: string;
  viewOnly: boolean;
  sendKey: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  clipboardPasteFrom: ReturnType<typeof vi.fn>;
}

const fakes = vi.hoisted(() => ({ rfbs: [] as FakeRfb[] }));

vi.mock("@novnc/novnc", () => ({
  default: class extends EventTarget {
    static messages = { setDesktopSize: vi.fn() };
    viewOnly = false;
    sendKey = vi.fn();
    disconnect = vi.fn();
    focus = vi.fn();
    clipboardPasteFrom = vi.fn();
    constructor(
      _host: HTMLElement,
      readonly url: string,
    ) {
      super();
      fakes.rfbs.push(this as unknown as FakeRfb);
    }
  },
}));

afterEach(() => {
  fakes.rfbs.length = 0;
});

describe("createLiveView", () => {
  it("connects to the URL view-only, reports live, and sends keys only once interactive", async () => {
    const states: LiveViewState[] = [];
    const host = document.createElement("div");
    const view = createLiveView(host, {
      url: async () => "wss://example.test/vnc?ticket=1",
      onState: (state) => states.push(state),
    });
    await vi.waitFor(() => expect(fakes.rfbs).toHaveLength(1));
    const rfb = fakes.rfbs[0]!;
    expect(rfb.url).toBe("wss://example.test/vnc?ticket=1");
    expect(rfb.viewOnly).toBe(true);

    rfb.dispatchEvent(new Event("connect"));
    expect(states).toEqual(["connecting", "live"]);

    view.sendKeys([{ keysym: 0x61, code: "KeyA", down: true }]);
    expect(rfb.sendKey).not.toHaveBeenCalled();
    view.setInteractive(true);
    expect(rfb.viewOnly).toBe(false);
    view.sendKeys([{ keysym: 0x61, code: "KeyA", down: true }]);
    expect(rfb.sendKey).toHaveBeenCalledWith(0x61, "KeyA", true);

    view.close();
    expect(rfb.disconnect).toHaveBeenCalled();
    expect(states.at(-1)).toBe("closed");
  });
});

describe("<LiveView>", () => {
  it("renders a viewer, follows the interactive prop and pastes through its handle", async () => {
    const ref = createRef<LiveViewHandle>();
    const onState = vi.fn();
    const { rerender, unmount } = render(
      <LiveView ref={ref} url="wss://example.test/vnc" onState={onState} />,
    );
    expect(screen.getByTestId("live-view")).toBeInTheDocument();
    await vi.waitFor(() => expect(fakes.rfbs).toHaveLength(1));
    const rfb = fakes.rfbs[0]!;
    act(() => {
      rfb.dispatchEvent(new Event("connect"));
    });
    expect(onState).toHaveBeenLastCalledWith("live");
    expect(rfb.viewOnly).toBe(true);

    rerender(<LiveView ref={ref} url="wss://example.test/vnc" onState={onState} interactive />);
    expect(rfb.viewOnly).toBe(false);
    ref.current!.paste("hello");
    expect(rfb.clipboardPasteFrom).toHaveBeenCalledWith("hello");

    unmount();
    expect(rfb.disconnect).toHaveBeenCalled();
  });
});
