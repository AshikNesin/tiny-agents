import { PAGE_DOOR_GLOBAL, PAGE_DOOR_MODULES } from "../../../shared/api/owner-plugins";

const DOOR = new RegExp(
  `^(${PAGE_DOOR_MODULES.map((name) => name.replace("/", "\\/")).join("|")})$`,
);

export async function compileOwnerPluginPage(file: string): Promise<string> {
  const { build, stop } = await import("esbuild");
  try {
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
  } finally {
    await stop();
  }
}
