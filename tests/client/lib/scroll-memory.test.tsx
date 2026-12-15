import React, { useRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import {
  HistoryEntryContext,
  offsetKeeper,
  useScrollMemory,
  type HistoryEntry,
} from "@/lib/scroll-memory";

function Page() {
  const ref = useRef<HTMLDivElement>(null);
  useScrollMemory(ref, "page", offsetKeeper);
  return <div ref={ref} data-testid="scroller" />;
}

function at(entry: HistoryEntry) {
  return (
    <HistoryEntryContext.Provider value={entry}>
      <Page />
    </HistoryEntryContext.Provider>
  );
}

function scroller() {
  const el = screen.getByTestId("scroller");
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: 3000 });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: 600 });
  return el;
}

async function scrollTo(el: HTMLElement, top: number) {
  el.scrollTop = top;
  fireEvent.scroll(el);
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

describe("scroll memory", () => {
  it("puts a page back where it was read when the owner comes back to that history entry", async () => {
    const view = render(at({ key: "home", back: false, from: null }));
    await scrollTo(scroller(), 1200);

    view.rerender(at({ key: "task", back: false, from: null }));
    await scrollTo(scroller(), 0);

    view.rerender(at({ key: "home", back: true, from: null }));
    await waitFor(() => expect(scroller().scrollTop).toBe(1200));
  });

  it("starts a fresh visit of the same page where the page starts", async () => {
    const view = render(at({ key: "list", back: false, from: null }));
    await scrollTo(scroller(), 900);

    view.rerender(at({ key: "other", back: false, from: null }));
    await scrollTo(scroller(), 0);
    view.rerender(at({ key: "list-again", back: false, from: null }));

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(scroller().scrollTop).toBe(0);
  });

  it("keeps the place when the page swaps its address in place on the way back", async () => {
    const view = render(at({ key: "first", back: false, from: null }));
    await scrollTo(scroller(), 700);

    view.rerender(at({ key: "away", back: false, from: null }));
    await scrollTo(scroller(), 0);
    view.rerender(at({ key: "swapped", back: true, from: "first" }));

    await waitFor(() => expect(scroller().scrollTop).toBe(700));
  });
});
