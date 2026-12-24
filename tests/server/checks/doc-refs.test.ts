import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

const SCRIPT = path.resolve("scripts/check-doc-refs.mjs");

const TREE: Record<string, string> = {
  "package.json": JSON.stringify({ scripts: { dev: "node src/app.ts" } }),
  ".gitignore": "dist/\n",
  "src/app.ts": "export {};\n",
  "src/pages/Home.tsx": "export {};\n",
  ".agents/skills/demo/scripts/run.mjs": "\n",
  ".agents/skills/demo/SKILL.md": "Run `scripts/run.mjs`.\n",
  "docs/adr/0001-old.md": "Lived in `src/gone.ts`. See [the guide](../guide.md).\n",
  "docs/guide.md": [
    "Start in [the app](../src/app.ts).",
    "Then read [the missing page](./missing.md).",
    "The build writes `dist/server.js`.",
    "Run `pnpm dev`, then `pnpm nope`.",
    "Pages import `src/pages/Home` and `./pages/Home`.",
  ].join("\n"),
  "docs/nested/page.md": [
    "Back to [the guide](/docs/guide.md).",
    'Read [the old page](/docs/gone.md "Gone").',
  ].join("\n"),
};

let root: string;

function runChecker(): { status: number | null; lines: string[] } {
  const result = spawnSync("node", [SCRIPT], { cwd: root, encoding: "utf8" });
  return { status: result.status, lines: result.stdout.trim().split("\n") };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "doc-refs-"));
  for (const [file, body] of Object.entries(TREE)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), body);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "."], { cwd: root });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("check-doc-refs", () => {
  it("fails on exactly the dead links and the unknown script, naming file and line", () => {
    const { status, lines } = runChecker();
    expect(status).toBe(1);
    expect(lines).toEqual([
      "docs/guide.md:2  missing link docs/missing.md. Fix the path or delete the sentence.",
      "docs/guide.md:4  missing script pnpm nope. Fix the path or delete the sentence.",
      "docs/nested/page.md:2  missing link docs/gone.md. Fix the path or delete the sentence.",
      "3 dangling references in 4 docs",
    ]);
  });

  it("reads docs that are not in git yet", () => {
    const draft = path.join(root, "docs/draft.md");
    writeFileSync(draft, "See [the plan](./plan.md).\n");
    try {
      expect(runChecker().lines).toContain(
        "docs/draft.md:1  missing link docs/plan.md. Fix the path or delete the sentence.",
      );
    } finally {
      rmSync(draft);
    }
  });

  it("passes once the dead references are fixed", () => {
    writeFileSync(
      path.join(root, "docs/guide.md"),
      "Start in [the app](../src/app.ts).\nRun `pnpm dev`.\n",
    );
    writeFileSync(path.join(root, "docs/nested/page.md"), "Back to [the guide](/docs/guide.md).\n");
    const { status, lines } = runChecker();
    expect(status).toBe(0);
    expect(lines).toEqual(["0 dangling references in 4 docs"]);
  });

  it("checks the links of every root doc, outside code spans only", () => {
    writeFileSync(
      path.join(root, "CONTRIBUTING.md"),
      [
        "Read [the testing guide](docs/testing.md).",
        "History may name `src/old.ts` and write `[text](target)` or ``[a](b.md)`` as code.",
      ].join("\n"),
    );
    execFileSync("git", ["add", "CONTRIBUTING.md"], { cwd: root });
    const { status, lines } = runChecker();
    expect(status).toBe(1);
    expect(lines).toContain(
      "CONTRIBUTING.md:1  missing link docs/testing.md. Fix the path or delete the sentence.",
    );
    expect(lines.filter((line) => line.startsWith("CONTRIBUTING.md"))).toHaveLength(1);
  });

  it("checks only the links of a research note, which names files as they were", () => {
    const note = "docs/research-notes/routines/notes/then.md";
    mkdirSync(path.dirname(path.join(root, note)), { recursive: true });
    writeFileSync(
      path.join(root, note),
      "It lived in `src/gone.ts` and ran with `pnpm nope`.\nSee [the design](../design.md).\n",
    );
    execFileSync("git", ["add", note], { cwd: root });
    const { lines } = runChecker();
    expect(lines.filter((line) => line.startsWith("docs/research-notes/"))).toEqual([
      `${note}:2  missing link docs/research-notes/routines/design.md. Fix the path or delete the sentence.`,
    ]);
  });
});

describe("check-doc-refs in a child project", () => {
  let child: string;
  const CHILD_TREE: Record<string, string> = {
    "package.json": JSON.stringify({ name: "child-app" }),
    ".groot/boilerplate-sync.json": JSON.stringify({
      boilerplate: { name: "groot" },
      additional_exclusions: ["docs/PRD.md"],
    }),
    "AGENTS.md": "Start in `src/missing-app.ts`.\n",
    "docs/features/todos.md": "Groot's demo lives in `src/todo/Todos.tsx`.\n",
    ".agents/skills/groot-sync/SKILL.md": "See `tests/server/jobs/queue.test.ts`.\n",
    "docs/PRD.md": "The widget is `src/widget.ts`.\n",
  };

  beforeAll(() => {
    child = mkdtempSync(path.join(tmpdir(), "doc-refs-child-"));
    for (const [file, body] of Object.entries(CHILD_TREE)) {
      mkdirSync(path.dirname(path.join(child, file)), { recursive: true });
      writeFileSync(path.join(child, file), body);
    }
    execFileSync("git", ["init", "-q"], { cwd: child });
    execFileSync("git", ["add", "."], { cwd: child });
  });

  afterAll(() => rmSync(child, { recursive: true, force: true }));

  it("checks the docs the child owns and skips the ones synced from groot", () => {
    const result = spawnSync("node", [SCRIPT], { cwd: child, encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout.trim().split("\n")).toEqual([
      "AGENTS.md:1  missing path src/missing-app.ts. Fix the path or delete the sentence.",
      "docs/PRD.md:1  missing path src/widget.ts. Fix the path or delete the sentence.",
      "2 dangling references in 2 docs",
    ]);
  });

  it("checks the synced docs too when package.json opts in", () => {
    writeFileSync(
      path.join(child, "package.json"),
      JSON.stringify({ name: "child-app", docRefs: { checkSyncedDocs: true } }),
    );
    const result = spawnSync("node", [SCRIPT], { cwd: child, encoding: "utf8" });
    writeFileSync(path.join(child, "package.json"), CHILD_TREE["package.json"]!);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      "docs/features/todos.md:1  missing path src/todo/Todos.tsx. Fix the path or delete the sentence.",
    );
  });
});
