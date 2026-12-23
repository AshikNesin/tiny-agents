import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const SRC = "apps/web/src";
const SHARED = `${SRC}/shared`;
const PLUGINS = `${SRC}/core-plugins`;

const ALLOWED: Readonly<Record<string, string>> = {
  [`${SHARED}/bot-stream.ts`]: `${PLUGINS}/routines/contract`,
  [`${SHARED}/task-state.ts`]: `${PLUGINS}/t3code/contract`,
};

type Sources = Record<string, string>;

function pluginImports(file: string, source: string): string[] {
  return [...source.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)]
    .map((match) => path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]!)))
    .filter((target) => target.startsWith(`${PLUGINS}/`));
}

function sharedProblems(sources: Sources, allowed = ALLOWED): string[] {
  const problems: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    if (!file.startsWith(`${SHARED}/`)) continue;
    for (const target of pluginImports(file, source)) {
      if (allowed[file] === target) continue;
      const plugin = target.slice(PLUGINS.length + 1).split("/")[0];
      problems.push(
        `${file} imports ${target}. Code in ${SHARED}/ is for the core and every plugin, so it does not read a plugin: git mv the file into ${PLUGINS}/${plugin}/ beside contract.ts if only that plugin reads it, or move the part it needs into ${SHARED}/.`,
      );
    }
  }
  for (const [file, target] of Object.entries(allowed)) {
    if (!pluginImports(file, sources[file] ?? "").includes(target)) {
      problems.push(
        `${file} no longer imports ${target}. Delete its line from ALLOWED in tests/server/checks/shared-shape.test.ts.`,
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
  it("reads no plugin but the two contracts on the list, in the real tree", () => {
    const sources = readSources();
    expect(Object.keys(sources)).toContain(`${SHARED}/time-zone.ts`);
    expect(sharedProblems(sources)).toEqual([]);
  });

  it("refuses a shared file that reads a plugin", () => {
    expect(
      sharedProblems(
        {
          [`${SHARED}/notes-format.ts`]:
            'import type { Note } from "../core-plugins/notes/contract";\n',
          [`${SHARED}/machines/note.ts`]:
            'const load = () => import("../../core-plugins/notes/note");\n',
          [`${SHARED}/json.ts`]:
            'import { z } from "zod";\nimport { parse } from "./api/common";\n',
        },
        {},
      ),
    ).toEqual([
      "apps/web/src/shared/notes-format.ts imports apps/web/src/core-plugins/notes/contract. Code in apps/web/src/shared/ is for the core and every plugin, so it does not read a plugin: git mv the file into apps/web/src/core-plugins/notes/ beside contract.ts if only that plugin reads it, or move the part it needs into apps/web/src/shared/.",
      "apps/web/src/shared/machines/note.ts imports apps/web/src/core-plugins/notes/note. Code in apps/web/src/shared/ is for the core and every plugin, so it does not read a plugin: git mv the file into apps/web/src/core-plugins/notes/ beside contract.ts if only that plugin reads it, or move the part it needs into apps/web/src/shared/.",
    ]);
  });

  it("allows only the listed contract for a listed file", () => {
    const listed = { [`${SHARED}/bot-stream.ts`]: `${PLUGINS}/routines/contract` };
    expect(
      sharedProblems(
        {
          [`${SHARED}/bot-stream.ts`]:
            'import type { RoutineTrigger } from "../core-plugins/routines/contract";\n',
        },
        listed,
      ),
    ).toEqual([]);
    expect(
      sharedProblems(
        {
          [`${SHARED}/bot-stream.ts`]:
            'import type { RoutineTrigger } from "../core-plugins/routines/contract";\nimport { nextOccurrence } from "../core-plugins/routines/schedule";\n',
        },
        listed,
      ),
    ).toEqual([
      "apps/web/src/shared/bot-stream.ts imports apps/web/src/core-plugins/routines/schedule. Code in apps/web/src/shared/ is for the core and every plugin, so it does not read a plugin: git mv the file into apps/web/src/core-plugins/routines/ beside contract.ts if only that plugin reads it, or move the part it needs into apps/web/src/shared/.",
    ]);
  });

  it("refuses a list entry its file no longer needs", () => {
    expect(
      sharedProblems(
        { [`${SHARED}/bot-stream.ts`]: 'import type { ChatMessage } from "@tiny-agents/agent";\n' },
        { [`${SHARED}/bot-stream.ts`]: `${PLUGINS}/routines/contract` },
      ),
    ).toEqual([
      "apps/web/src/shared/bot-stream.ts no longer imports apps/web/src/core-plugins/routines/contract. Delete its line from ALLOWED in tests/server/checks/shared-shape.test.ts.",
    ]);
  });
});
