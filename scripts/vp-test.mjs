import { spawnSync } from "node:child_process";
import process from "node:process";
import { pathToFileURL } from "node:url";

export function vitestArgs(argv) {
  return argv.filter((arg) => arg !== "--");
}

export function vitestEnv(args, env) {
  const { TZ: _machineZone, ...rest } = env;
  return args.includes("vitest.config.server.ts") ? rest : { ...rest, TZ: "UTC" };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = vitestArgs(process.argv.slice(2));
  const result = spawnSync("vp", ["test", "run", ...args], {
    stdio: "inherit",
    env: vitestEnv(args, process.env),
  });
  process.exit(result.status ?? 1);
}
