import path from "node:path";
import type { Message, Plugin } from "esbuild";
import { errorText } from "@tiny-agents/std";
import { app } from "../../app-root";
import {
  OWNER_PLUGIN_PAGE_FILE,
  PAGE_DOOR_APP,
  PAGE_DOOR_APP_EXPORTS,
  PAGE_DOOR_GLOBAL,
  PAGE_DOOR_MODULES,
  type OwnerPluginFile,
} from "../../../shared/api/owner-plugins";

const DOOR = new RegExp(
  `^(${PAGE_DOOR_MODULES.map((name) => name.replace("/", "\\/")).join("|")})$`,
);

type Esbuild = typeof import("esbuild");

function theCallerGetsThisError(): void {}

function withEsbuild<T>(work: (esbuild: Esbuild) => Promise<T>): Promise<T> {
  const run = async () => {
    const esbuild = await import("esbuild");
    try {
      return await work(esbuild);
    } finally {
      await esbuild.stop();
    }
  };
  const result = app().ownerPluginCompiles.then(run);
  app().ownerPluginCompiles = result.then(() => undefined, theCallerGetsThisError);
  return result;
}

function pageDoor(moduleText: (name: string) => string): Plugin {
  return {
    name: "tiny-agents-door",
    setup(setup) {
      setup.onResolve({ filter: DOOR }, (args) => ({ path: args.path, namespace: "door" }));
      setup.onLoad({ filter: /.*/, namespace: "door" }, (args) => ({
        contents: moduleText(args.path),
        loader: "js",
      }));
    },
  };
}

const runningDoor = (name: string) =>
  `module.exports = globalThis.${PAGE_DOOR_GLOBAL}[${JSON.stringify(name)}];`;

const checkedDoor = (name: string) =>
  name === PAGE_DOOR_APP
    ? `export let ${PAGE_DOOR_APP_EXPORTS.join(", ")};`
    : "module.exports = globalThis.door;";

const ownFilesOnly = (root: string): Plugin => ({
  name: "own-files-only",
  setup(setup) {
    setup.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind === "entry-point") return undefined;
      const inside = !path
        .relative(root, path.resolve(args.resolveDir, args.path))
        .startsWith("..");
      if (/^\.\.?\//.test(args.path) && inside) return undefined;
      return {
        errors: [
          {
            text: `Cannot import "${args.path}": a page half may import only ${PAGE_DOOR_MODULES[0]}, ${PAGE_DOOR_APP} and the plugin's own files.`,
          },
        ],
      };
    });
  },
});

const problemText = ({ location, text }: Message) =>
  location ? `${location.file}:${location.line}: ${text}` : text;

export function ownerPluginPageProblems(root: string): Promise<string[]> {
  return withEsbuild(async ({ build }) => {
    try {
      const { metafile, warnings } = await build({
        entryPoints: [path.join(root, OWNER_PLUGIN_PAGE_FILE)],
        absWorkingDir: root,
        bundle: true,
        write: false,
        metafile: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        jsx: "automatic",
        tsconfigRaw: {},
        logLevel: "silent",
        plugins: [pageDoor(checkedDoor), ownFilesOnly(root)],
      });
      const problems = warnings.filter((w) => w.id === "import-is-undefined").map(problemText);
      if (!Object.values(metafile.outputs).some((output) => output.exports.includes("default"))) {
        problems.push(
          `${OWNER_PLUGIN_PAGE_FILE}: it must default-export defineWebPlugin({ ... }).`,
        );
      }
      return problems;
    } catch (error) {
      const { errors } = error as { errors?: Message[] };
      return errors?.map(problemText) ?? [errorText(error)];
    }
  });
}

export function compileOwnerPluginPage(file: string): Promise<string> {
  return withEsbuild(async ({ build }) => {
    const result = await build({
      entryPoints: [file],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      logLevel: "silent",
      plugins: [pageDoor(runningDoor)],
    });
    return result.outputFiles[0]!.text;
  });
}

const SOURCE = /\.(ts|tsx)$/;

export async function ownerPluginSyntaxProblem(file: OwnerPluginFile): Promise<string | null> {
  const kind = SOURCE.exec(file.path)?.[1];
  if (kind !== "ts" && kind !== "tsx") return null;
  return withEsbuild(async ({ transform }) => {
    try {
      await transform(file.text, { loader: kind, jsx: "automatic", logLevel: "silent" });
      return null;
    } catch (error) {
      return `${file.path}: ${errorText(error)}`;
    }
  });
}
