import { mkdtemp, mkdir, readFile, writeFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { configPath } from "../../../.groot/lib/config";

const exec = promisify(execFile);
export const TIMEOUT = 60_000;

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@localhost",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@localhost",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};

export async function git(dir: string, ...args: string[]): Promise<string> {
  const { stdout } = await exec("git", ["-C", dir, ...args], { env: GIT_ENV });
  return stdout.trim();
}

export async function write(root: string, file: string, content: string): Promise<void> {
  const dest = join(root, file);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, content);
}

export async function commitAll(dir: string, message: string): Promise<string> {
  await git(dir, "add", "-A");
  await git(dir, "commit", "-m", message);
  return git(dir, "rev-parse", "HEAD");
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function editConfig(root: string, edit: (config: any) => void): Promise<void> {
  const config = JSON.parse(await readFile(configPath(root), "utf-8"));
  edit(config);
  await writeFile(configPath(root), JSON.stringify(config));
  await commitAll(root, "edit the sync config");
}

export const CORE_FILE = "packages/core/src/util.ts";
export const DOC_FILE = "docs/guide.md";
export const APP_FILE = "apps/web/src/server/api/todo.ts";

export const coreContent = (a: string, b: string): string =>
  [
    `export const a = ${a};`,
    "",
    "export function helper(): number {",
    "  return 0;",
    "}",
    "",
    `export const b = ${b};`,
    "",
  ].join("\n");

export interface Fixture {
  root: string;
  bp: string;
  child: string;
  baseCommit: string;
  name: string;
}

export async function createFixture(): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), "groot-sync-test-"));
  const bp = join(root, "boilerplate");
  const child = join(root, "child");

  await mkdir(bp, { recursive: true });
  await git(bp, "init", "-b", "main");
  await write(bp, CORE_FILE, coreContent("1", "2"));
  await write(bp, DOC_FILE, "# Guide\n");
  await write(bp, APP_FILE, "export const todo = true;\n");
  const baseCommit = await commitAll(bp, "initial boilerplate");

  await exec("git", ["clone", "-q", bp, child], { env: GIT_ENV });

  const name = `groot-fixture-${randomBytes(6).toString("hex")}`;
  await write(
    child,
    ".groot/boilerplate-sync.json",
    JSON.stringify(
      {
        boilerplate: { name, repo: `file://${bp}` },
        last_sync: { commit: baseCommit, date: new Date().toISOString() },
        additional_exclusions: [],
      },
      null,
      2,
    ) + "\n",
  );
  await commitAll(child, "add sync config");

  return { root, bp, child, baseCommit, name };
}
