import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { root: { type: "string" } } });
const root = values.root ?? process.cwd();
const mobile = path.join(root, "mobile");
const versionsFile = path.join(mobile, "android", "version.properties");
const changesetCli = path.join(process.cwd(), "node_modules", ".bin", "changeset");

function versionPending(dir) {
  const notes = path.join(dir, ".changeset");
  if (!existsSync(notes)) return false;
  if (!readdirSync(notes).some((file) => file.endsWith(".md") && file !== "README.md")) {
    return false;
  }
  execFileSync(changesetCli, ["version"], { cwd: dir, stdio: "inherit" });
  return true;
}

function raiseAndroidVersion() {
  const text = readFileSync(versionsFile, "utf8");
  const name = /^VERSION_NAME=(.*)$/m.exec(text)?.[1]?.trim();
  const code = Number(/^VERSION_CODE=(\d+)\s*$/m.exec(text)?.[1]);
  if (!name || !Number.isInteger(code)) {
    throw new Error(`${versionsFile} needs VERSION_NAME and a whole-number VERSION_CODE.`);
  }
  const { version } = JSON.parse(readFileSync(path.join(mobile, "package.json"), "utf8"));
  if (version === name) return;
  writeFileSync(
    versionsFile,
    text
      .replace(/^VERSION_NAME=.*$/m, `VERSION_NAME=${version}`)
      .replace(/^VERSION_CODE=.*$/m, `VERSION_CODE=${code + 1}`),
  );
  console.log(`android: ${name} (${code}) -> ${version} (${code + 1})`);
}

versionPending(root);
if (versionPending(mobile)) raiseAndroidVersion();
