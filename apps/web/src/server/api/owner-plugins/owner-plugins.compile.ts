import path from "node:path";
import type { Message, Plugin } from "esbuild";
import { errorText } from "@tiny-agents/std";
import { app } from "../../app-root";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
  PAGE_DOOR_APP,
  PAGE_DOOR_APP_EXPORTS,
  PAGE_DOOR_GLOBAL,
  type OwnerPluginFile,
} from "../../../shared/api/owner-plugins";
import { PAGE_HOST_KEYS } from "../../../shared/plugin-host-keys.gen";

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

export interface PluginHome {
  root: string;
  standsAt: string | null;
}

const HOST_NAMESPACE = "host";
const HOST_LOCAL = "__tinyAgentsHost";
export const SERVER_HOST_GLOBAL = "__tinyAgentsServerHost";
const PAGE_OFFERED: ReadonlySet<string> = new Set(PAGE_HOST_KEYS);
const RELATIVE = /^\.\.?(\/|$)/;
const SOURCE_FILE = /(\/index)?\.(ts|tsx)$/;

export function hostKey(home: PluginHome, resolveDir: string, wanted: string): string | null {
  if (!RELATIVE.test(wanted)) return wanted;
  const from = path.relative(home.root, resolveDir).split(path.sep).join("/");
  const inside = path.posix.normalize(path.posix.join(from, wanted));
  if (!inside.startsWith("..")) return null;
  if (home.standsAt === null) return `outside:${wanted}`;
  const at = path.posix.normalize(path.posix.join(home.standsAt, inside));
  return at.startsWith("..") ? `outside:${wanted}` : `~/${at.replace(SOURCE_FILE, "")}`;
}

type HostModuleText = (key: string) => string;

const runningHost: HostModuleText = (key) =>
  `module.exports = ${HOST_LOCAL}[${JSON.stringify(key)}];`;

const checkedHost: HostModuleText = (key) =>
  key === PAGE_DOOR_APP
    ? `export let ${PAGE_DOOR_APP_EXPORTS.join(", ")};`
    : "module.exports = globalThis.host;";

function hostDoor(
  home: PluginHome,
  offered: ReadonlySet<string> | null,
  used: Set<string>,
  moduleText: HostModuleText = runningHost,
): Plugin {
  return {
    name: "tiny-agents-host",
    setup(setup) {
      setup.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === "entry-point" || args.namespace === HOST_NAMESPACE) return undefined;
        const key = hostKey(home, args.resolveDir, args.path);
        if (key === null) return undefined;
        if (offered && !offered.has(key)) {
          return {
            errors: [
              {
                text: `Cannot import "${args.path}": a plugin may import its own files and what the app offers to plugins, which read_plugin lists.`,
              },
            ],
          };
        }
        used.add(key);
        return { path: key, namespace: HOST_NAMESPACE };
      });
      setup.onLoad({ filter: /.*/, namespace: HOST_NAMESPACE }, (args) => ({
        contents: moduleText(args.path),
        loader: "js",
      }));
    },
  };
}

export function hostImports(entry: string, home: PluginHome): Promise<string[]> {
  return withEsbuild(async ({ build }) => {
    const used = new Set<string>();
    await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      jsx: "automatic",
      tsconfigRaw: {},
      logLevel: "silent",
      plugins: [hostDoor(home, null, used)],
    });
    return [...used].toSorted();
  });
}

const problemText = ({ location, text }: Message) =>
  location ? `${location.file}:${location.line}: ${text}` : text;

export function ownerPluginPageProblems(home: PluginHome): Promise<string[]> {
  return withEsbuild(async ({ build }) => {
    try {
      const { metafile, warnings } = await build({
        entryPoints: [path.join(home.root, OWNER_PLUGIN_PAGE_FILE)],
        absWorkingDir: home.root,
        bundle: true,
        write: false,
        metafile: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        jsx: "automatic",
        tsconfigRaw: {},
        logLevel: "silent",
        plugins: [hostDoor(home, PAGE_OFFERED, new Set(), checkedHost)],
      });
      const problems = warnings.filter((w) => w.id === "import-is-undefined").map(problemText);
      if (
        home.standsAt === null &&
        !Object.values(metafile.outputs).some((output) => output.exports.includes("default"))
      ) {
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

export function compileOwnerPluginPage(home: PluginHome): Promise<string> {
  return withEsbuild(async ({ build }) => {
    const used = new Set<string>();
    const result = await build({
      entryPoints: [path.join(home.root, OWNER_PLUGIN_PAGE_FILE)],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      jsx: "automatic",
      tsconfigRaw: {},
      logLevel: "silent",
      plugins: [hostDoor(home, PAGE_OFFERED, used)],
    });
    const wanted = JSON.stringify([...used].toSorted());
    return `const ${HOST_LOCAL} = await globalThis.${PAGE_DOOR_GLOBAL}(${wanted});\n${result.outputFiles[0]!.text}`;
  });
}

export interface CompiledServerHalf {
  text: string;
  inputs: string[];
}

export function compileBuiltInServer(
  home: PluginHome,
  offered: ReadonlySet<string>,
): Promise<CompiledServerHalf> {
  return withEsbuild(async ({ build }) => {
    const used = new Set<string>();
    const result = await build({
      entryPoints: [path.join(home.root, OWNER_PLUGIN_SERVER_FILE)],
      absWorkingDir: home.root,
      bundle: true,
      write: false,
      metafile: true,
      format: "esm",
      platform: "node",
      target: "node22",
      tsconfigRaw: {},
      logLevel: "silent",
      plugins: [hostDoor(home, offered, used)],
    });
    const wanted = JSON.stringify([...used].toSorted());
    return {
      text: `const ${HOST_LOCAL} = await globalThis.${SERVER_HOST_GLOBAL}(${wanted});\n${result.outputFiles[0]!.text}`,
      inputs: Object.keys(result.metafile.inputs).filter((file) => !file.includes(":")),
    };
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
