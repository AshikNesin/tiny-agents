import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

const SCRIPT = path.resolve("scripts/adr-index.mjs");

const INTRO = "# Architecture Decision Records\n\nIntro stays.\n";

const INDEX = `${INTRO}
## Index

| #    | Title                                            | Status                    |
| ---- | ------------------------------------------------ | ------------------------- |
| 0001 | [Keep notes](0001-keep-notes.md)                 | accepted (see 0002, 0009) |
| 0002 | [Notes move to \`docs/\`](0002-notes-move.md)      | accepted                  |
| 0009 | [Drop the old notes](0009-drop-the-old-notes.md) | proposed                  |
`;

let root: string;

const adr = (file: string) => path.join(root, "docs/adr", file);
const readme = () => readFileSync(adr("README.md"), "utf8");

function run(...args: string[]) {
  const { status, stdout, stderr } = spawnSync("node", [SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { status, stdout: stdout.trim(), errors: stderr.trim().split("\n").filter(Boolean) };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "adr-index-"));
  mkdirSync(path.join(root, "docs/adr"), { recursive: true });
  writeFileSync(adr("README.md"), `${INTRO}\n## Index\n\n| 0001 | typed by hand |\n`);
  writeFileSync(
    adr("0001-keep-notes.md"),
    "# 0001 — Keep notes\n\n- Status: accepted (amended by [0002](0002-notes-move.md):\n  where they go); the rest replaced by\n  [0009](0009-drop-the-old-notes.md)\n- Date: 2026-01-01\n\n## Context\n\nSee 0044.\n",
  );
  writeFileSync(
    adr("0002-notes-move.md"),
    "# ADR 0002: Notes move to `docs/`\n\n- Status: **accepted** (amends [0001](0001-keep-notes.md))\n- Date: 2026-01-02\n",
  );
  writeFileSync(
    adr("0009-drop-the-old-notes.md"),
    "# 0009: Drop the old notes\n\n- Status: **proposed**\n- Date: 2026-01-03\n",
  );
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("the ADR index", () => {
  it("is written from each file's title and status, and then passes the gate", () => {
    expect(run()).toMatchObject({
      status: 1,
      errors: [
        "docs/adr/README.md: the index differs from the ADR files. Run `pnpm gen:adr-index` and commit the result.",
      ],
    });
    expect(run("--write").status).toBe(0);
    expect(readme()).toBe(INDEX);
    expect(run()).toEqual({
      status: 0,
      stdout: "ADR index: 3 records, next free number 0010",
      errors: [],
    });
  });

  it("settles a merge conflict left in the table", () => {
    writeFileSync(
      adr("README.md"),
      `${INTRO}\n## Index\n\n<<<<<<< HEAD\n| 0002 | ours |\n=======\n| 0009 | theirs |\n>>>>>>> main\n`,
    );
    expect(run("--write").status).toBe(0);
    expect(readme()).toBe(INDEX);
  });

  it("fails when two files share a number, naming the next free one, and writes nothing", () => {
    const before = readme();
    writeFileSync(
      adr("0002-second-idea.md"),
      "# ADR 0002: Second idea\n\n- Status: **accepted**\n",
    );
    expect(run("--write")).toMatchObject({
      status: 1,
      errors: [
        "docs/adr/0002-notes-move.md and docs/adr/0002-second-idea.md share the number 0002. Give the one your branch adds 0010, the next free number, in its file name, its heading and every link to it, then run `pnpm gen:adr-index`.",
      ],
    });
    expect(readme()).toBe(before);
  });

  it("fails a file whose heading kept its old number or whose status is not a known one", () => {
    writeFileSync(adr("0010-renumbered.md"), "# ADR 0009: Renumbered\n\n- Status: done\n");
    expect(run()).toMatchObject({
      status: 1,
      errors: [
        'docs/adr/0010-renumbered.md: name the file NNNN-short-slug.md and start it with "# ADR NNNN: Title", with one number in both.',
        'docs/adr/0010-renumbered.md: add a line under the title that starts "- Status: " and then accepted, proposed, superseded or reverted.',
      ],
    });
  });

  it("lets only the files numbered by the kit share a number", () => {
    const list = /const NUMBERED_BY_GROOT = \[([^\]]*)\]/.exec(readFileSync(SCRIPT, "utf8"))?.[1];
    expect(list?.match(/"[^"]+"/g)).toEqual([
      '"0004-hono-drizzle-sqlite-workers.md"',
      '"0005-base-ui-replaces-radix.md"',
      '"0006-one-ai-provider-layer.md"',
      '"0007-one-contract-per-api-slice.md"',
      '"0008-one-declaration-per-feature.md"',
    ]);
  });
});
