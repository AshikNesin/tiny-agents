import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { describe, expect, it } from "vite-plus/test";
import {
  createMemoryCapability,
  type MemoryPageEntry,
  type MemorySnapshot,
  type MemoryStore,
} from "../../../../packages/agent/src/index";

const page = (
  path: string,
  content: string,
  extra: Partial<MemoryPageEntry> = {},
): MemoryPageEntry => ({
  path,
  scope: path === "USER.md" || path.startsWith("shared/") ? "owner" : "bot",
  summary: "",
  content,
  revision: 1,
  charLimit: path === "USER.md" ? 1_800 : path === "MEMORY.md" ? 3_200 : 12_000,
  updatedAt: "2026-11-01T00:00:00.000Z",
  ...extra,
});

function sectionOver(store: MemoryStore) {
  const section = createMemoryCapability(store).extension.sections!.find(
    (s) => s.key === "memory",
  )!;
  let shown: Record<string, string> = {};
  return async () => {
    const text = await section.render({ conversationId: 7, shown } as never, BACKGROUND_CONTEXT);
    shown = text === undefined ? {} : { memory: `<memory>\n${text}\n</memory>` };
    return text;
  };
}

describe("memory section", () => {
  it("keeps the shown block for this chat's own updates, and refreshes for external edits", async () => {
    let snap: MemorySnapshot = {
      ownerCore: page("USER.md", "- Lives in Chennai."),
      botCore: null,
      topics: [],
    };
    const render = sectionOver({ snapshot: async () => snap });
    const first = await render();
    expect(first).toContain("- Lives in Chennai.");

    snap = {
      ...snap,
      botCore: page("MEMORY.md", "- Prefers TypeScript.", { learnedHere: true }),
    };
    expect(await render()).toBe(first);

    snap = {
      ...snap,
      ownerCore: page("USER.md", "- Lives in Chennai.\n- Has a dog named Bruno."),
    };
    const second = await render();
    expect(second).toContain("- Has a dog named Bruno.");
    expect(second).toContain("- Prefers TypeScript.");

    snap = { ownerCore: null, botCore: null, topics: [] };
    expect(await render()).toBeUndefined();
  });
});
