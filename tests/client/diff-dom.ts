import { waitFor } from "@testing-library/react";

export async function diffRoot(within: ParentNode = document): Promise<ShadowRoot> {
  let root: ShadowRoot | null | undefined;
  await waitFor(() => {
    root = within.querySelector("diffs-container")?.shadowRoot;
    if (!root?.querySelector("[data-gutter] [data-column-number]")) throw new Error("not drawn");
  });
  return root!;
}

export function diffText(root: ShadowRoot): string[] {
  return [...root.querySelectorAll("[data-content] > [data-line]")].map((l) => l.textContent ?? "");
}

export function lineNumber(root: ShadowRoot, no: number, side: "new" | "old" = "new"): Element {
  const found = [...root.querySelectorAll(`[data-gutter] > [data-column-number="${no}"]`)].find(
    (el) => (el.getAttribute("data-line-type") === "change-deletion") === (side === "old"),
  );
  if (!found) throw new Error(`no ${side} line ${no} in the gutter`);
  return found;
}
