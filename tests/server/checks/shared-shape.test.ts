import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const SRC = "apps/web/src";
const SHARED = `${SRC}/shared`;
const PLUGINS = `${SRC}/core-plugins`;

type Sources = Record<string, string>;

function pluginImports(file: string, source: string): string[] {
  return [...source.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)]
    .map((match) => path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]!)))
    .filter((target) => target.startsWith(`${PLUGINS}/`));
}

function sharedProblems(sources: Sources): string[] {
  const problems: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    if (!file.startsWith(`${SHARED}/`)) continue;
    for (const target of pluginImports(file, source)) {
      const plugin = target.slice(PLUGINS.length + 1).split("/")[0];
      problems.push(
        `${file} imports ${target}. Code in ${SHARED}/ is for the core and every plugin, so it does not read a plugin: git mv the file into ${PLUGINS}/${plugin}/ beside contract.ts if only that plugin reads it, or move the part it needs into ${SHARED}/.`,
      );
    }
  }
  return problems;
}

function readSources(): Sources {
  const sources: Sources = {};
  for (const entry of readdirSync(SHARED, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    const file = path.posix.join(entry.parentPath.split(path.sep).join("/"), entry.name);
    sources[file] = readFileSync(file, "utf8");
  }
  return sources;
}

describe("shared code", () => {
  it("reads no plugin in the real tree", () => {
    const sources = readSources();
    expect(Object.keys(sources)).toContain(`${SHARED}/time-zone.ts`);
    expect(sharedProblems(sources)).toEqual([]);
  });

  it("refuses a shared file that reads a plugin", () => {
    expect(
      sharedProblems({
        [`${SHARED}/notes-format.ts`]:
          'import type { Note } from "../core-plugins/notes/contract";\n',
        [`${SHARED}/machines/note.ts`]:
          'const load = () => import("../../core-plugins/notes/note");\n',
        [`${SHARED}/json.ts`]: 'import { z } from "zod";\nimport { parse } from "./api/common";\n',
      }),
    ).toEqual([
      "apps/web/src/shared/notes-format.ts imports apps/web/src/core-plugins/notes/contract. Code in apps/web/src/shared/ is for the core and every plugin, so it does not read a plugin: git mv the file into apps/web/src/core-plugins/notes/ beside contract.ts if only that plugin reads it, or move the part it needs into apps/web/src/shared/.",
      "apps/web/src/shared/machines/note.ts imports apps/web/src/core-plugins/notes/note. Code in apps/web/src/shared/ is for the core and every plugin, so it does not read a plugin: git mv the file into apps/web/src/core-plugins/notes/ beside contract.ts if only that plugin reads it, or move the part it needs into apps/web/src/shared/.",
    ]);
  });
});
