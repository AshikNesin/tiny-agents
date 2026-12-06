import { spawnSync } from "node:child_process";
import process from "node:process";
import { pathToFileURL } from "node:url";

export function vitestArgs(argv) {
  return argv.filter((arg) => arg !== "--");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = spawnSync("vp", ["test", "run", ...vitestArgs(process.argv.slice(2))], {
    stdio: "inherit",
  });
  process.exit(result.status ?? 1);
}
