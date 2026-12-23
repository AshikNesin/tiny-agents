import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const SRC = "apps/web/src";
const PLUGINS = `${SRC}/core-plugins`;
const SERVER_LIST = `${SRC}/server/plugins.ts`;
const WEB_LIST = `${SRC}/client/plugins.ts`;

type Sources = Record<string, string>;

function imports(file: string, source: string): string[] {
  return [...source.matchAll(/(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)].map((match) =>
    path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1]!)),
  );
}

function pluginOf(file: string): string | undefined {
  return file.startsWith(`${PLUGINS}/`) ? file.slice(PLUGINS.length + 1).split("/")[0] : undefined;
}

function part(file: string): string {
  return file.split("/").slice(5).join("/");
}

const DOORS = ["contract", "server/public", "web/public"];

const isServerPart = (inside: string) => inside === "plugin" || inside.startsWith("server");
const isWebPart = (inside: string) => inside === "web" || inside.startsWith("web/");
const strip = (file: string) => file.replace(/\.tsx?$/, "");

function shapeProblems(sources: Sources): string[] {
  const problems: string[] = [];
  const folders = new Set(Object.keys(sources).flatMap((file) => pluginOf(file) ?? []));

  for (const folder of [...folders].toSorted()) {
    const has = (name: string) => `${PLUGINS}/${folder}/${name}` in sources;
    if (!has("plugin.ts") && !has("web.tsx")) {
      problems.push(
        `${PLUGINS}/${folder}/ has neither plugin.ts nor web.tsx. A plugin folder holds a server half, a page half or both.`,
      );
    }
    for (const index of ["index.ts", "index.tsx"]) {
      if (has(`web/${index}`)) {
        problems.push(
          `${PLUGINS}/${folder}/web/${index} makes "./web" mean two files, since web.tsx sits beside it. Import the file by its own name and delete the index.`,
        );
      }
    }
    const listed = (list: string, half: string) =>
      imports(list, sources[list] ?? "").includes(`${PLUGINS}/${folder}/${half}`);
    if (has("plugin.ts") && !listed(SERVER_LIST, "plugin")) {
      problems.push(
        `${PLUGINS}/${folder}/plugin.ts is not in ${SERVER_LIST}. Import it there and add it to the list.`,
      );
    }
    if (has("web.tsx") && !listed(WEB_LIST, "web")) {
      problems.push(
        `${PLUGINS}/${folder}/web.tsx is not in ${WEB_LIST}. Import it there and add it to the list.`,
      );
    }
  }

  for (const [file, source] of Object.entries(sources)) {
    const from = pluginOf(file);
    const inside = from ? strip(part(file)) : "";
    for (const target of imports(file, source)) {
      const to = pluginOf(target);
      const targetPart = to ? part(target) : "";
      if (from && isWebPart(inside)) {
        if ((to === from && isServerPart(targetPart)) || target.startsWith(`${SRC}/server`)) {
          problems.push(
            `${file} imports ${target}, which is server code. A page half runs in the browser: share types through contract.ts and call the server through its endpoints.`,
          );
        }
      }
      if (from && isServerPart(inside)) {
        if ((to === from && isWebPart(targetPart)) || target.startsWith(`${SRC}/client`)) {
          problems.push(
            `${file} imports ${target}, which is page code. A server half does not load React components: share types through contract.ts.`,
          );
        }
      }
      if (to && to !== from) {
        const list = file === SERVER_LIST || file === WEB_LIST;
        if (!list && !DOORS.includes(targetPart)) {
          problems.push(
            `${file} imports ${target}. Outside its folder, the ${to} plugin is used only through its doors: contract.ts for types and endpoints, server/public.ts for server code and web/public.ts for page code. Export it from the door, or reach it through a slot.`,
          );
        }
        const fromServer = from ? isServerPart(inside) : file.startsWith(`${SRC}/server/`);
        const fromWeb = from ? isWebPart(inside) : file.startsWith(`${SRC}/client/`);
        if (fromWeb && targetPart === "server/public") {
          problems.push(
            `${file} imports ${target}, which is server code. Page code uses a plugin through its contract.ts and web/public.ts.`,
          );
        }
        if (fromServer && targetPart === "web/public") {
          problems.push(
            `${file} imports ${target}, which is page code. Server code uses a plugin through its contract.ts and server/public.ts.`,
          );
        }
      }
    }
  }
  return problems;
}

function readSources(): Sources {
  const sources: Sources = {};
  for (const entry of readdirSync(SRC, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    const file = path.posix.join(entry.parentPath.split(path.sep).join("/"), entry.name);
    sources[file] = readFileSync(file, "utf8");
  }
  return sources;
}

const lists: Sources = {
  [SERVER_LIST]: 'import { notesPlugin } from "../core-plugins/notes/plugin";\n',
  [WEB_LIST]: 'import { notesWeb } from "../core-plugins/notes/web";\n',
};

const notes: Sources = {
  ...lists,
  [`${PLUGINS}/notes/plugin.ts`]: 'import routes from "./server/notes.routes";\n',
  [`${PLUGINS}/notes/web.tsx`]: 'const Page = () => import("./web/NotesPage");\n',
  [`${PLUGINS}/notes/contract.ts`]: "export interface Note {}\n",
  [`${PLUGINS}/notes/server/notes.routes.ts`]:
    'import type { Note } from "../contract";\nimport { db } from "../../../server/db";\n',
  [`${PLUGINS}/notes/web/NotesPage.tsx`]:
    'import type { Note } from "../contract";\nimport { useResource } from "../../../client/queries/resource";\n',
};

describe("plugin folders", () => {
  it("hold whole plugins that both lists know, in the real tree", () => {
    const sources = readSources();
    expect(Object.keys(sources).some((file) => file.startsWith(`${PLUGINS}/memory/`))).toBe(true);
    expect(shapeProblems(sources)).toEqual([]);
  });

  it("accept a plugin with two halves that share a contract", () => {
    expect(shapeProblems(notes)).toEqual([]);
  });

  it("refuse a half that its list leaves out", () => {
    expect(shapeProblems({ ...notes, [WEB_LIST]: "" })).toEqual([
      "apps/web/src/core-plugins/notes/web.tsx is not in apps/web/src/client/plugins.ts. Import it there and add it to the list.",
    ]);
    expect(shapeProblems({ ...notes, [SERVER_LIST]: "" })).toEqual([
      "apps/web/src/core-plugins/notes/plugin.ts is not in apps/web/src/server/plugins.ts. Import it there and add it to the list.",
    ]);
  });

  it("refuse a folder with no half", () => {
    expect(shapeProblems({ [`${PLUGINS}/loose/helper.ts`]: "" })).toEqual([
      "apps/web/src/core-plugins/loose/ has neither plugin.ts nor web.tsx. A plugin folder holds a server half, a page half or both.",
    ]);
  });

  it("refuse an index file inside a half", () => {
    expect(shapeProblems({ ...notes, [`${PLUGINS}/notes/web/index.ts`]: "" })).toEqual([
      'apps/web/src/core-plugins/notes/web/index.ts makes "./web" mean two files, since web.tsx sits beside it. Import the file by its own name and delete the index.',
    ]);
  });

  it("refuse a page half that imports server code", () => {
    const leaky = {
      ...notes,
      [`${PLUGINS}/notes/web/NotesPage.tsx`]: 'import { store } from "../server/notes.routes";\n',
    };
    expect(shapeProblems(leaky)).toEqual([
      "apps/web/src/core-plugins/notes/web/NotesPage.tsx imports apps/web/src/core-plugins/notes/server/notes.routes, which is server code. A page half runs in the browser: share types through contract.ts and call the server through its endpoints.",
    ]);
  });

  it("refuse a server half that imports page code", () => {
    const leaky = {
      ...notes,
      [`${PLUGINS}/notes/plugin.ts`]: 'import { toast } from "../../client/lib/errors";\n',
    };
    expect(shapeProblems(leaky)).toEqual([
      "apps/web/src/core-plugins/notes/plugin.ts imports apps/web/src/client/lib/errors, which is page code. A server half does not load React components: share types through contract.ts.",
    ]);
  });

  it("refuse reaching into a plugin past its doors, and allow each door from its side", () => {
    const core = `${SRC}/server/api/bots/bots.runtime.ts`;
    const page = `${SRC}/client/components/ChatPane.tsx`;
    expect(
      shapeProblems({
        ...notes,
        [core]:
          'import type { Note } from "../../../core-plugins/notes/contract";\nimport { store } from "../../../core-plugins/notes/server/public";\n',
        [page]: 'import { NotesPanel } from "../../core-plugins/notes/web/public";\n',
      }),
    ).toEqual([]);
    expect(
      shapeProblems({
        ...notes,
        [core]: 'import { store } from "../../../core-plugins/notes/server/notes.routes";\n',
      }),
    ).toEqual([
      "apps/web/src/server/api/bots/bots.runtime.ts imports apps/web/src/core-plugins/notes/server/notes.routes. Outside its folder, the notes plugin is used only through its doors: contract.ts for types and endpoints, server/public.ts for server code and web/public.ts for page code. Export it from the door, or reach it through a slot.",
    ]);
    expect(
      shapeProblems({
        ...notes,
        [page]: 'import { store } from "../../core-plugins/notes/server/public";\n',
      }),
    ).toEqual([
      "apps/web/src/client/components/ChatPane.tsx imports apps/web/src/core-plugins/notes/server/public, which is server code. Page code uses a plugin through its contract.ts and web/public.ts.",
    ]);
    expect(
      shapeProblems({
        ...notes,
        [core]: 'import { NotesPanel } from "../../../core-plugins/notes/web/public";\n',
      }),
    ).toEqual([
      "apps/web/src/server/api/bots/bots.runtime.ts imports apps/web/src/core-plugins/notes/web/public, which is page code. Server code uses a plugin through its contract.ts and server/public.ts.",
    ]);
  });
});
