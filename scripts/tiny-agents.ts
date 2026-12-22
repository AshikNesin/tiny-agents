import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { runCli } from "../packages/cli/src/cli";
import { createLoginStore } from "../packages/cli/src/store";

const OPENERS: Partial<Record<NodeJS.Platform, readonly [string, ...string[]]>> = {
  darwin: ["open"],
  win32: ["rundll32", "url.dll,FileProtocolHandler"],
};

function ignoreMissingOpener(): void {}

function openUrl(url: string): void {
  const [command, ...args] = OPENERS[process.platform] ?? ["xdg-open"];
  const child = spawn(command, [...args, url], { stdio: "ignore", detached: true });
  child.on("error", ignoreMissingOpener);
  child.unref();
}

const config = process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config");

void runCli(process.argv.slice(2), {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
  openUrl,
  stdin: () => text(process.stdin),
  env: process.env,
  store: createLoginStore(path.join(config, "tiny-agents")),
}).then((code) => {
  process.exitCode = code;
});
