/**
 * @vitest-environment jsdom
 *
 * The mention and slash list in the chat composer. It only draws rows: which
 * rows show, which one is active and what the keys do belong to useComposer
 * (tests/client/lib/use-composer.test.tsx) and the ChatPane wiring tests.
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { MentionAutocomplete, type MentionableBot } from "@/components/MentionAutocomplete";

const BOTS: MentionableBot[] = [
  { id: "b1", name: "Ada", description: "Loves proofs" },
  { id: "b2", name: "Grace", description: "Ships compilers" },
  { id: "b3", name: "Pi", description: "Math sidekick" },
];

function renderList(items = BOTS, active = 0) {
  const onPick = vi.fn();
  const onHover = vi.fn();
  render(<MentionAutocomplete items={items} active={active} onPick={onPick} onHover={onHover} />);
  return { onPick, onHover };
}

const options = () => screen.findAllByRole("option");

describe("MentionAutocomplete", () => {
  it("renders every row with its description", async () => {
    renderList();
    expect(await options()).toHaveLength(3);
    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("Loves proofs")).toBeInTheDocument();
  });

  it("marks the active row selected", async () => {
    renderList(BOTS, 2);
    expect((await options()).map((row) => row.getAttribute("aria-selected"))).toEqual([
      "false",
      "false",
      "true",
    ]);
  });

  it("renders nothing for an empty list", () => {
    renderList([]);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("picks the clicked row by its index and reports the hovered one", async () => {
    const { onPick, onHover } = renderList();
    fireEvent.mouseEnter((await options())[1]!);
    fireEvent.click((await options())[2]!);
    expect(onHover).toHaveBeenCalledWith(1);
    expect(onPick).toHaveBeenCalledWith(2);
  });
});
