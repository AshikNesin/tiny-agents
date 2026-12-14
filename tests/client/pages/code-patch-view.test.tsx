import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { PatchView } from "@/pages/code/UnifiedDiff";
import { diffRoot, diffText, lineNumber } from "../diff-dom";

describe("a patch from the agent", () => {
  it("draws a patch that starts at its first hunk, numbered from the hunk", async () => {
    render(
      <PatchView
        path="src/app.ts"
        patch={"@@ -10,3 +10,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n const c = 4;\n"}
      />,
    );
    const root = await diffRoot();
    expect(diffText(root)).toEqual([
      "const a = 1;",
      "const b = 2;",
      "const b = 3;",
      "const c = 4;",
    ]);
    expect(lineNumber(root, 11, "old").textContent).toBe("11");
    expect(lineNumber(root, 11, "new").textContent).toBe("11");
  });
});
