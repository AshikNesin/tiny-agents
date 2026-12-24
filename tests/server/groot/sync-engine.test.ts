import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { randomUUID } from "node:crypto";
import { rm, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { runSync } from "../../../.groot/lib/engine";
import { readBaselineInfo, BASELINE_REF } from "../../../.groot/lib/baseline";
import {
  TIMEOUT,
  APP_FILE,
  CORE_FILE,
  DOC_FILE,
  commitAll,
  coreContent,
  createFixture,
  editConfig,
  exists,
  git,
  write,
  type Fixture,
} from "./fixture";

describe("groot sync engine (integration)", () => {
  let fx: Fixture;

  beforeEach(async () => {
    fx = await createFixture();
  });

  afterEach(async () => {
    await rm(fx.root, { recursive: true, force: true });
  });

  it(
    "check mode reports changes without touching the working tree",
    async () => {
      await write(fx.bp, CORE_FILE, coreContent("100", "2"));
      await write(fx.bp, "packages/core/src/new.ts", "export const fresh = true;\n");
      await rm(join(fx.bp, DOC_FILE));
      await write(fx.bp, APP_FILE, "export const todo = false;\n");
      await commitAll(fx.bp, "upstream changes");

      const result = await runSync(fx.child, {
        mode: "check",
        skipConflicts: false,
        force: false,
      });

      expect(result.autoApply.map((f) => f.file).sort()).toEqual([
        "packages/core/src/new.ts",
        CORE_FILE,
      ]);
      expect(result.deleted).toEqual([DOC_FILE]);
      expect(result.conflicts).toEqual([]);
      expect(result.skipped.appSpecific).toContain(APP_FILE);

      expect(await readFile(join(fx.child, CORE_FILE), "utf-8")).toContain("const a = 1;");
      expect(await exists(join(fx.child, DOC_FILE))).toBe(true);
      expect(await exists(join(fx.child, "packages/core/src/new.ts"))).toBe(false);
      expect(await readBaselineInfo(fx.child)).toBeNull();

      const report = JSON.parse(await readFile(join(fx.child, ".groot/sync-report.json"), "utf-8"));
      expect(report.autoApply).toHaveLength(2);
      expect(report.deleted).toEqual([DOC_FILE]);
    },
    TIMEOUT,
  );

  it(
    "apply updates files, syncs deletions, advances the baseline, and is idempotent",
    async () => {
      await write(fx.bp, CORE_FILE, coreContent("100", "2"));
      await write(fx.bp, "packages/core/src/new.ts", "export const fresh = true;\n");
      await rm(join(fx.bp, DOC_FILE));
      const target = await commitAll(fx.bp, "upstream changes");

      const result = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: false,
        force: false,
      });
      expect(result.autoApply).toHaveLength(2);
      expect(result.deleted).toEqual([DOC_FILE]);

      expect(await readFile(join(fx.child, CORE_FILE), "utf-8")).toContain("const a = 100;");
      expect(await exists(join(fx.child, "packages/core/src/new.ts"))).toBe(true);
      expect(await exists(join(fx.child, DOC_FILE))).toBe(false);

      const baseline = await readBaselineInfo(fx.child);
      expect(baseline?.boilerplateCommit).toBe(target);
      const tree = await git(fx.child, "ls-tree", "-r", "--name-only", BASELINE_REF);
      expect(tree).toContain(CORE_FILE);
      expect(tree).not.toContain(APP_FILE);

      const config = JSON.parse(
        await readFile(join(fx.child, ".groot/boilerplate-sync.json"), "utf-8"),
      );
      expect(config.last_sync.commit).toBe(target);

      await git(fx.child, "add", "-A");
      await git(fx.child, "commit", "-m", "adopt sync");
      const again = await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });
      expect(again.autoApply).toEqual([]);
      expect(again.autoMerged).toEqual([]);
      expect(again.conflicts).toEqual([]);
      expect(again.deleted).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    "preserves local changes via 3-way merge and raises real conflicts",
    async () => {
      await write(fx.child, CORE_FILE, coreContent("1", "999"));
      await commitAll(fx.child, "local customization");
      await write(fx.bp, CORE_FILE, coreContent("42", "2"));
      await commitAll(fx.bp, "upstream change");

      const merged = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: false,
        force: false,
      });
      expect(merged.autoMerged.map((f) => f.file)).toEqual([CORE_FILE]);
      const content = await readFile(join(fx.child, CORE_FILE), "utf-8");
      expect(content).toContain("const a = 42;");
      expect(content).toContain("const b = 999;");
      await commitAll(fx.child, "adopt merge");

      await write(fx.child, CORE_FILE, coreContent("7", "999"));
      await commitAll(fx.child, "local conflicting change");
      await write(fx.bp, CORE_FILE, coreContent("8", "2"));
      await commitAll(fx.bp, "upstream conflicting change");

      const conflicted = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: false,
        force: false,
      });
      expect(conflicted.conflicts.map((c) => c.file)).toEqual([CORE_FILE]);
      const withMarkers = await readFile(join(fx.child, CORE_FILE), "utf-8");
      expect(withMarkers).toContain("<<<<<<<");
      expect(withMarkers).toContain(">>>>>>>");

      const manifest = JSON.parse(
        await readFile(join(fx.child, ".groot/needs-review/manifest.json"), "utf-8"),
      );
      expect(manifest.conflicts[0].file).toBe(CORE_FILE);
    },
    TIMEOUT,
  );

  it(
    "--skip-conflicts records the conflict without writing markers",
    async () => {
      await write(fx.child, CORE_FILE, coreContent("7", "2"));
      await commitAll(fx.child, "local change");
      await write(fx.bp, CORE_FILE, coreContent("8", "2"));
      await commitAll(fx.bp, "upstream change");

      const result = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: true,
        force: false,
      });
      expect(result.conflicts.map((c) => c.file)).toEqual([CORE_FILE]);

      const content = await readFile(join(fx.child, CORE_FILE), "utf-8");
      expect(content).not.toContain("<<<<<<<");
      expect(content).toContain("const a = 7;");
      expect(await exists(join(fx.child, ".groot/needs-review/manifest.json"))).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "refuses to overwrite uncommitted changes unless --force",
    async () => {
      await write(fx.bp, CORE_FILE, coreContent("100", "2"));
      await commitAll(fx.bp, "upstream change");
      await write(fx.child, CORE_FILE, coreContent("1", "3"));

      await expect(
        runSync(fx.child, { mode: "apply", skipConflicts: false, force: false }),
      ).rejects.toThrow(/uncommitted changes/);

      expect(await readFile(join(fx.child, CORE_FILE), "utf-8")).toContain("const b = 3;");
      expect(await readBaselineInfo(fx.child)).toBeNull();

      const forced = await runSync(fx.child, { mode: "apply", skipConflicts: false, force: true });
      expect(forced.autoMerged.map((f) => f.file)).toEqual([CORE_FILE]);
      const content = await readFile(join(fx.child, CORE_FILE), "utf-8");
      expect(content).toContain("const a = 100;");
      expect(content).toContain("const b = 3;");
    },
    TIMEOUT,
  );

  it(
    "keeps a modified file that was deleted upstream and flags it for review",
    async () => {
      await write(fx.child, DOC_FILE, "# Guide\n\nLocal additions.\n");
      await commitAll(fx.child, "local doc changes");
      await rm(join(fx.bp, DOC_FILE));
      await commitAll(fx.bp, "remove guide upstream");

      const result = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: false,
        force: false,
      });
      expect(result.reviewDeletions).toEqual([DOC_FILE]);
      expect(result.deleted).toEqual([]);
      expect(await exists(join(fx.child, DOC_FILE))).toBe(true);
    },
    TIMEOUT,
  );

  it(
    "first adoption of a newly kit-owned path does not resurrect a committed deletion",
    async () => {
      const TARGET = "tests/server/core/kv.test.ts";
      const childCfg = join(fx.child, ".groot/boilerplate-sync.json");

      const writeCfg = async (exclusions: string[]): Promise<void> => {
        await writeFile(
          childCfg,
          JSON.stringify(
            {
              boilerplate: { name: fx.name, repo: `file://${fx.bp}` },
              last_sync: { commit: fx.baseCommit, date: new Date().toISOString() },
              additional_exclusions: exclusions,
            },
            null,
            2,
          ) + "\n",
        );
      };

      await write(fx.bp, TARGET, "import { test } from 'vitest';\ntest('kv', () => {});\n");
      const kitCommit = await commitAll(fx.bp, "kit: add kv suite");

      await write(fx.child, TARGET, "import { test } from 'vitest';\ntest('kv', () => {});\n");
      await commitAll(fx.child, "adopt kit kv suite");

      await writeCfg(["tests/server/core/**"]);
      await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });
      await commitAll(fx.child, "sync under old classifier");
      const oldBaseline = await git(fx.child, "ls-tree", "-r", "--name-only", BASELINE_REF);
      expect(oldBaseline).not.toContain(TARGET);

      await git(fx.child, "rm", "-q", TARGET);
      await commitAll(fx.child, "drop kv suite");

      await writeCfg([]);
      await commitAll(fx.child, "adopt ownership classifier");

      const result = await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });

      expect(result.keptLocalDeletions).toContain(TARGET);
      expect(result.autoApply.map((f) => f.file)).not.toContain(TARGET);
      expect(await exists(join(fx.child, TARGET))).toBe(false);
      expect(kitCommit).toBeTruthy();

      await commitAll(fx.child, "after first adoption sync");
      const again = await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });
      expect(again.autoApply.map((f) => f.file)).not.toContain(TARGET);
      expect(again.keptLocalDeletions).toContain(TARGET);
      expect(await exists(join(fx.child, TARGET))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "restores a synced file that was written but never committed then swept (phantom deletion)",
    async () => {
      const PHANTOM = "packages/core/src/phantom.ts";
      await write(fx.bp, PHANTOM, "export const phantom = true;\n");
      await commitAll(fx.bp, "add phantom upstream");

      await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });
      expect(await exists(join(fx.child, PHANTOM))).toBe(true);

      await rm(join(fx.child, PHANTOM));

      const result = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: false,
        force: false,
      });
      expect(result.autoApply.map((f) => f.file)).toContain(PHANTOM);
      expect(result.keptLocalDeletions).not.toContain(PHANTOM);
      expect(await exists(join(fx.child, PHANTOM))).toBe(true);
      expect(await readFile(join(fx.child, PHANTOM), "utf-8")).toContain("phantom = true");
    },
    TIMEOUT,
  );

  it(
    "respects a committed deletion of a synced file (real deletion, not phantom)",
    async () => {
      const TARGET = "packages/core/src/disposable.ts";
      await write(fx.bp, TARGET, "export const disposable = true;\n");
      await commitAll(fx.bp, "add disposable upstream");

      await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });
      await commitAll(fx.child, "adopt disposable");

      await rm(join(fx.child, TARGET));
      await commitAll(fx.child, "drop disposable");

      const result = await runSync(fx.child, {
        mode: "check",
        skipConflicts: false,
        force: false,
      });
      expect(result.keptLocalDeletions).toContain(TARGET);
      expect(result.autoApply.map((f) => f.file)).not.toContain(TARGET);
      expect(await exists(join(fx.child, TARGET))).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "self-heals when the baseline ref is missing or stale",
    async () => {
      await write(fx.bp, CORE_FILE, coreContent("100", "2"));
      await commitAll(fx.bp, "upstream change");

      await runSync(fx.child, { mode: "apply", skipConflicts: false, force: false });
      await git(fx.child, "add", "-A");
      await git(fx.child, "commit", "-m", "adopt sync");

      await git(fx.child, "update-ref", "-d", BASELINE_REF);
      expect(await readBaselineInfo(fx.child)).toBeNull();

      await write(fx.bp, CORE_FILE, coreContent("200", "2"));
      const target = await commitAll(fx.bp, "another upstream change");

      const result = await runSync(fx.child, {
        mode: "apply",
        skipConflicts: false,
        force: false,
      });
      expect(result.autoApply.map((f) => f.file)).toEqual([CORE_FILE]);
      expect(await readFile(join(fx.child, CORE_FILE), "utf-8")).toContain("const a = 200;");
      expect((await readBaselineInfo(fx.child))?.boilerplateCommit).toBe(target);
    },
    TIMEOUT,
  );

  it(
    "sorts the dependencies an older sync appended, and then leaves package.json as it is",
    async () => {
      const manifest = (dependencies: object, name = "child") =>
        `{ "name": "${name}", "files": ["dist"], "dependencies": ${JSON.stringify(dependencies)} }\n`;
      await write(fx.bp, "package.json", manifest({ a: "1", b: "1" }, "groot"));
      const commit = await commitAll(fx.bp, "add a dependency");
      await write(fx.child, "package.json", manifest({ b: "1", a: "1" }));
      const config = join(fx.child, ".groot/boilerplate-sync.json");
      await writeFile(config, (await readFile(config, "utf-8")).replace(fx.baseCommit, commit));
      await commitAll(fx.child, "sync with an older engine");

      const options = { mode: "apply", skipConflicts: false, force: false } as const;
      const sorted = await runSync(fx.child, options);
      expect(sorted.autoMerged.map((f) => f.file)).toEqual(["package.json"]);
      const { dependencies } = JSON.parse(
        await readFile(join(fx.child, "package.json"), "utf-8"),
      ) as { dependencies: object };
      expect(Object.keys(dependencies)).toEqual(["a", "b"]);

      await write(fx.child, "package.json", manifest({ a: "1", b: "1" }));
      await commitAll(fx.child, "format");
      expect((await runSync(fx.child, options)).autoMerged).toEqual([]);
    },
    TIMEOUT,
  );

  describe("a path that the sync rules only now cover", () => {
    const PATH = "tests/server/core/kv.test.ts";
    const apply = (root: string) =>
      runSync(root, { mode: "apply", skipConflicts: true, force: false });
    const read = (root: string) => readFile(join(root, PATH), "utf-8");

    const setExclusions = (root: string, exclusions: string[]) =>
      editConfig(root, (config) => (config.additional_exclusions = exclusions));
    const forgetRules = (root: string) =>
      editConfig(root, (config) => (config.last_sync.rules = "0123456789ab"));

    async function syncWithOldRules(): Promise<void> {
      await setExclusions(fx.child, ["tests/server/core/**"]);
      await apply(fx.child);
      await setExclusions(fx.child, []);
      await forgetRules(fx.child);
    }

    async function freshClone(): Promise<string> {
      const dir = join(fx.root, `clone-${randomUUID()}`);
      await git(fx.root, "clone", "-q", fx.child, dir);
      expect(await readBaselineInfo(dir)).toBeNull();
      return dir;
    }

    beforeEach(async () => {
      await write(fx.bp, PATH, "// version 1\n");
      await commitAll(fx.bp, "add the kv suite");
      await write(fx.child, PATH, "// version 1\n");
      await commitAll(fx.child, "start from the template");
      await write(fx.bp, PATH, "// version 2\n");
      await commitAll(fx.bp, "change the kv suite");
    });

    it(
      "updates an old groot copy, in the checkout that ran the last sync and in a fresh clone",
      async () => {
        await syncWithOldRules();
        expect(await read(fx.child)).toBe("// version 1\n");

        for (const root of [await freshClone(), fx.child]) {
          const result = await apply(root);
          expect(result.autoApply.map((f) => f.file)).toEqual([PATH]);
          expect(result.conflicts).toEqual([]);
          expect(result.outdated).toEqual([PATH]);
          expect(result.unconfirmed).toEqual([]);
          expect(await read(root)).toBe("// version 2\n");
          expect(await git(root, "cat-file", "-p", `${BASELINE_REF}:${PATH}`)).toBe("// version 2");
        }
      },
      TIMEOUT,
    );

    it(
      "recognizes a copy that is older than the shallow clone's history",
      async () => {
        const tree = await git(fx.bp, "rev-parse", "HEAD^{tree}");
        let head = await git(fx.bp, "rev-parse", "HEAD");
        for (let i = 0; i < 101; i++) {
          head = await git(fx.bp, "commit-tree", tree, "-p", head, "-m", `later ${i}`);
        }
        await git(fx.bp, "update-ref", "HEAD", head);
        await syncWithOldRules();

        const root = await freshClone();
        expect((await apply(root)).autoApply.map((f) => f.file)).toEqual([PATH]);
        expect(await read(root)).toBe("// version 2\n");
      },
      TIMEOUT,
    );

    it(
      "keeps a copy with local changes and lists it until a sync has recorded the new rules",
      async () => {
        await write(fx.child, PATH, "// version 1\n// ours\n");
        await commitAll(fx.child, "customize the kv suite");
        await syncWithOldRules();

        const root = await freshClone();
        const result = await apply(root);
        expect(result.unconfirmed).toEqual([PATH]);
        expect(result.autoApply).toEqual([]);
        expect(await read(root)).toBe("// version 1\n// ours\n");
        const report = JSON.parse(await readFile(join(root, ".groot/sync-report.json"), "utf-8"));
        expect(report.unconfirmed).toEqual([PATH]);

        await git(root, "update-ref", "-d", BASELINE_REF);
        expect((await apply(root)).unconfirmed).toEqual([]);

        expect((await apply(fx.child)).conflicts.map((c) => c.file)).toEqual([PATH]);
      },
      TIMEOUT,
    );

    it(
      "keeps an old copy that the child went back to, and lists it",
      async () => {
        await apply(fx.child);
        await commitAll(fx.child, "sync version 2");
        await write(fx.child, PATH, "// version 1\n");
        await commitAll(fx.child, "go back to version 1");
        await write(fx.bp, PATH, "// version 3\n");
        await commitAll(fx.bp, "change the kv suite again");
        expect((await apply(fx.child)).conflicts.map((c) => c.file)).toEqual([PATH]);
        await forgetRules(fx.child);

        const root = await freshClone();
        const result = await apply(root);
        expect(result.autoApply).toEqual([]);
        expect(result.unconfirmed).toEqual([PATH]);
        expect(await read(root)).toBe("// version 1\n");
      },
      TIMEOUT,
    );

    it.each([
      {
        change: "cover one more path",
        before: ["tests/server/core/**"],
        after: [],
        covers: [PATH],
      },
      { change: "exclude one more path", before: [], after: ["tests/server/core/**"], covers: [] },
    ])(
      "leaves the other files alone when the rules $change",
      async ({ before, after, covers }) => {
        await write(fx.bp, CORE_FILE, coreContent("8", "2"));
        await commitAll(fx.bp, "change the core file");
        await setExclusions(fx.child, before);
        await apply(fx.child);
        await write(fx.child, CORE_FILE, coreContent("1", "2"));
        await write(fx.child, DOC_FILE, "# Our guide\n");
        await commitAll(fx.child, "go back to the old core file, change the guide");
        await setExclusions(fx.child, after);

        const root = await freshClone();
        const result = await apply(root);
        expect(result.autoApply.map((f) => f.file)).toEqual(covers);
        expect(result.outdated).toEqual(covers);
        expect(result.unconfirmed).toEqual([]);
        expect(result.conflicts).toEqual([]);
        expect(await readFile(join(root, CORE_FILE), "utf-8")).toBe(coreContent("1", "2"));
        expect(await readFile(join(root, DOC_FILE), "utf-8")).toBe("# Our guide\n");
      },
      TIMEOUT,
    );

    it(
      "reports a customized copy as a conflict in a fresh clone too, once the rules are recorded",
      async () => {
        await write(fx.child, PATH, "// version 1\n// ours\n");
        await setExclusions(fx.child, ["tests/server/core/**"]);
        await apply(fx.child);
        await setExclusions(fx.child, []);

        for (const root of [await freshClone(), fx.child]) {
          const result = await apply(root);
          expect(result.conflicts.map((c) => c.file)).toEqual([PATH]);
          expect(result.unconfirmed).toEqual([]);
          expect(await read(root)).toBe("// version 1\n// ours\n");
        }
      },
      TIMEOUT,
    );
  });

  it(
    "reads a CRLF checkout as the text git stores",
    async () => {
      await write(fx.bp, CORE_FILE, coreContent("8", "2"));
      await commitAll(fx.bp, "upstream change");
      const root = join(fx.root, "crlf");
      await git(fx.root, "clone", "-q", "-c", "core.autocrlf=true", fx.child, root);
      expect(await readFile(join(root, DOC_FILE), "utf-8")).toBe("# Guide\r\n");

      const result = await runSync(root, { mode: "apply", skipConflicts: true, force: false });
      expect(result.unconfirmed).toEqual([]);
      expect(result.conflicts).toEqual([]);
      expect(result.autoApply.map((f) => f.file)).toEqual([CORE_FILE]);
    },
    TIMEOUT,
  );
});
