import { describe, expect, it } from "vite-plus/test";
import { bumpMobileRelease } from "../../../scripts/lib/mobile-bump";

const PROPERTIES = "# APP-owned.\nVERSION_NAME=0.21.0\nVERSION_CODE=34\n";
const PACKAGE = '{\n  "name": "groot-mobile",\n  "version": "0.21.0",\n  "private": true\n}\n';
const CHANGELOG = "# Changelog\n\n## 0.21.0\n\n### Minor Changes\n\n- The drawer has one list.\n";

const files = { properties: PROPERTIES, packageJson: PACKAGE, changelog: CHANGELOG };

describe("bumpMobileRelease", () => {
  it("moves every version file to the next minor release in one step", () => {
    const next = bumpMobileRelease(files, {
      kind: "minor",
      entry: "Voice input in the composer.",
      mainCode: 34,
    });
    expect(next.version).toBe("0.22.0");
    expect(next.properties).toBe("# APP-owned.\nVERSION_NAME=0.22.0\nVERSION_CODE=35\n");
    expect(next.packageJson).toBe(
      '{\n  "name": "groot-mobile",\n  "version": "0.22.0",\n  "private": true\n}\n',
    );
    expect(next.changelog).toBe(
      "# Changelog\n\n## 0.22.0\n\n### Minor Changes\n\n- Voice input in the composer.\n\n## 0.21.0\n\n### Minor Changes\n\n- The drawer has one list.\n",
    );
  });

  it("takes a patch release under Patch Changes", () => {
    const next = bumpMobileRelease(files, {
      kind: "patch",
      entry: "Fix the drawer.",
      mainCode: 34,
    });
    expect(next.version).toBe("0.21.1");
    expect(next.changelog).toContain("## 0.21.1\n\n### Patch Changes\n\n- Fix the drawer.\n");
  });

  it("goes past a main that already took the next version code", () => {
    const next = bumpMobileRelease(files, { kind: "patch", entry: "Fix.", mainCode: 36 });
    expect(next.properties).toContain("VERSION_CODE=37\n");
  });
});
