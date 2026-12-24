import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

const SCRIPT = path.join(process.cwd(), "scripts", "version-packages.mjs");
const PROPERTIES = "mobile/android/version.properties";
const CHANGELOG = "mobile/CHANGELOG.md";
const RELEASED = "## 0.21.0\n\n### Minor Changes\n\n- The drawer has one list.\n";

let root: string;

function write(file: string, body: string) {
  mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
  writeFileSync(path.join(root, file), body);
}
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const release = () => spawnSync("node", [SCRIPT, "--root", root], { encoding: "utf8" });

const CONFIG = JSON.stringify({
  changelog: "@changesets/cli/changelog",
  commit: false,
  baseBranch: "main",
  privatePackages: { version: true, tag: false },
});

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "version-packages-"));
  symlinkSync(path.join(process.cwd(), "node_modules"), path.join(root, "node_modules"));
  write("package.json", '{ "name": "web", "version": "1.0.0", "private": true }\n');
  write("pnpm-workspace.yaml", 'packages:\n  - "."\n');
  write(".changeset/config.json", CONFIG);
  write(
    "mobile/package.json",
    '{ "name": "groot-mobile", "version": "0.21.0", "private": true }\n',
  );
  write("mobile/pnpm-workspace.yaml", 'packages:\n  - "."\n');
  write("mobile/.changeset/config.json", CONFIG);
  write("mobile/.changeset/README.md", "# Changesets\n");
  write(PROPERTIES, "# APP-owned.\nVERSION_NAME=0.21.0\nVERSION_CODE=34\n");
  write(CHANGELOG, `# Changelog\n\n${RELEASED}`);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("version-packages", () => {
  it("turns two waiting Android notes into one release with the next version code", () => {
    write(
      "mobile/.changeset/a.md",
      '---\n"groot-mobile": minor\n---\n\nVoice notes can be paused.\n',
    );
    write(
      "mobile/.changeset/b.md",
      '---\n"groot-mobile": patch\n---\n\nThe drawer closes on back.\n',
    );

    expect(release().status).toBe(0);

    expect(read(PROPERTIES)).toBe("# APP-owned.\nVERSION_NAME=0.22.0\nVERSION_CODE=35\n");
    expect(JSON.parse(read("mobile/package.json")).version).toBe("0.22.0");
    expect(read(CHANGELOG)).toBe(
      `# Changelog\n\n## 0.22.0\n\n### Minor Changes\n\n- Voice notes can be paused.\n\n### Patch Changes\n\n- The drawer closes on back.\n\n${RELEASED}`,
    );
    expect(existsSync(path.join(root, "mobile/.changeset/a.md"))).toBe(false);
    expect(existsSync(path.join(root, "mobile/.changeset/README.md"))).toBe(true);
    expect(JSON.parse(read("package.json")).version).toBe("1.0.0");
  });

  it("leaves the Android version alone when only the web has notes", () => {
    write(".changeset/a.md", '---\n"web": patch\n---\n\nFix the header.\n');

    expect(release().status).toBe(0);

    expect(JSON.parse(read("package.json")).version).toBe("1.0.1");
    expect(read(PROPERTIES)).toBe("# APP-owned.\nVERSION_NAME=0.21.0\nVERSION_CODE=34\n");
  });

  it("keeps the version code when every waiting note says the app does not change", () => {
    write("mobile/.changeset/a.md", "---\n---\n");

    expect(release().status).toBe(0);

    expect(read(PROPERTIES)).toBe("# APP-owned.\nVERSION_NAME=0.21.0\nVERSION_CODE=34\n");
    expect(existsSync(path.join(root, "mobile/.changeset/a.md"))).toBe(false);
  });
});
