import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_FILE = /\.test\.tsx?$/;

export const MODULE_MOCK = /\bvi\.(mock|doMock|unmock|doUnmock|resetModules)\(/;

export const PROCESS_REGISTRY_AUDIT = /\b(listedFeatures|jobRunner\.unregistered)\(/;

export const MODULE_MOCK_OR_FAKE_TIMERS =
  /\bvi\.(mock|doMock|unmock|doUnmock|resetModules|useFakeTimers)\(/;

export function suitesMatching(
  dir: string,
  pattern: RegExp,
  except: readonly string[] = [],
): string[] {
  return readdirSync(path.join(REPO_ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => TEST_FILE.test(file))
    .map((file) => path.posix.join(dir, file.split(path.sep).join("/")))
    .filter((file) => !except.includes(file))
    .filter((file) => pattern.test(readFileSync(path.join(REPO_ROOT, file), "utf8")));
}
