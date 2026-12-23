import { errorText } from "@tiny-agents/std";
import { app } from "../../app-root";
import {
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
      plugins: [
        {
          name: "tiny-agents-door",
          setup(setup) {
            setup.onResolve({ filter: DOOR }, (args) => ({ path: args.path, namespace: "door" }));
            setup.onLoad({ filter: /.*/, namespace: "door" }, (args) => ({
              contents: `module.exports = globalThis.${PAGE_DOOR_GLOBAL}[${JSON.stringify(args.path)}];`,
              loader: "js",
            }));
          },
        },
      ],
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
