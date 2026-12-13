import { describe, expect, it } from "vite-plus/test";
import { defaultPermission } from "../../../../packages/agent/src/wire";
import { createMemoryCapability } from "../../../../packages/agent/src/toolkits/memory";

describe("memory tool permissions", () => {
  it("allows read, search, and write by default, but asks before deleting a page", () => {
    const memory = createMemoryCapability({
      snapshot: async () => null,
      readPage: async () => ({ status: "list", pages: [] }),
      writePage: async () => ({ status: "disabled" }),
      searchPages: async () => ({ status: "found", hits: [] }),
      deletePage: async () => ({ status: "not_found", path: "USER.md" }),
    });
    const byName = new Map(memory.tools.map((tool) => [tool.name, tool]));
    expect(defaultPermission(byName.get("memory_read")!)).toBe("allow");
    expect(defaultPermission(byName.get("memory_search")!)).toBe("allow");
    expect(defaultPermission(byName.get("memory_write")!)).toBe("allow");
    expect(defaultPermission(byName.get("memory_delete")!)).toBe("ask");
  });
});
