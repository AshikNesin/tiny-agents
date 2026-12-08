import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { useFitToHost, type HostSize } from "@/lib/use-fit-to-host";

interface Pending {
  size: HostSize;
  settle(ok: boolean): void;
}

function setup() {
  const host = document.createElement("div");
  let rect = { width: 800, height: 600 };
  host.getBoundingClientRect = () => rect as DOMRect;
  let notify = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const calls: Pending[] = [];
  const resize = (size: HostSize) =>
    new Promise<void>((resolve, reject) => {
      calls.push({
        size,
        settle: (ok) => (ok ? resolve() : reject(new Error("The browser could not be resized"))),
      });
    });
  const hook = renderHook(() => useFitToHost({ current: host }, "b1", resize));
  return {
    calls,
    sizes: () => calls.map((call) => call.size),
    hostIs(width: number, height: number) {
      rect = { width, height };
    },
    observe: () => act(() => notify()),
    fit: () => act(() => hook.result.current()),
    settle: (index: number, ok: boolean) =>
      act(async () => {
        calls[index]!.settle(ok);
        await Promise.resolve();
      }),
    advance: (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      }),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useFitToHost", () => {
  it("debounces a burst of host resizes into one resize of the latest size", async () => {
    const fit = setup();
    fit.observe();
    await fit.advance(100);
    fit.hostIs(1000, 700);
    fit.observe();
    await fit.advance(100);
    fit.observe();
    await fit.advance(149);
    expect(fit.sizes()).toEqual([]);
    await fit.advance(1);
    expect(fit.sizes()).toEqual([{ width: 1000, height: 700 }]);
  });

  it("does not start a resize while one is in flight", async () => {
    const fit = setup();
    fit.fit();
    expect(fit.sizes()).toEqual([{ width: 800, height: 600 }]);
    fit.observe();
    await fit.advance(150);
    fit.fit();
    await fit.advance(5_000);
    expect(fit.sizes()).toEqual([{ width: 800, height: 600 }]);
  });

  it("re-sends the latest size when the host changed mid-flight", async () => {
    const fit = setup();
    fit.fit();
    fit.hostIs(1000, 700);
    fit.observe();
    await fit.advance(150);
    await fit.settle(0, true);
    await fit.advance(149);
    expect(fit.sizes()).toEqual([{ width: 800, height: 600 }]);
    await fit.advance(1);
    expect(fit.sizes()).toEqual([
      { width: 800, height: 600 },
      { width: 1000, height: 700 },
    ]);
  });

  it("sends nothing more after a resize that worked and nothing changed", async () => {
    const fit = setup();
    fit.fit();
    await fit.settle(0, true);
    await fit.advance(10_000);
    expect(fit.calls).toHaveLength(1);
  });

  it("retries a failed resize after a second, twice, then leaves it", async () => {
    const fit = setup();
    fit.fit();
    await fit.settle(0, false);
    await fit.advance(999);
    expect(fit.calls).toHaveLength(1);
    await fit.advance(1);
    expect(fit.calls).toHaveLength(2);
    await fit.settle(1, false);
    await fit.advance(1000);
    expect(fit.calls).toHaveLength(3);
    await fit.settle(2, false);
    await fit.advance(10_000);
    expect(fit.calls).toHaveLength(3);
  });

  it("stops retrying once a retry worked", async () => {
    const fit = setup();
    fit.fit();
    await fit.settle(0, false);
    await fit.advance(1000);
    await fit.settle(1, true);
    await fit.advance(10_000);
    expect(fit.calls).toHaveLength(2);
  });
});
