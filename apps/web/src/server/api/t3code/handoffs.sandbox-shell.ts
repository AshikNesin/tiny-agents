import { shQuote } from "@tiny-agents/sandbox";
import { parseJson } from "@tiny-agents/std";
import { z } from "zod";

const NAME = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const OWNER = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/;
const SAFE = /^[A-Za-z0-9_./-]+$/;
const BRANCH_SLUG_MAX = 40;
const NPM_NO_TEST = /no test specified/;
const PACKAGE = z.object({ scripts: z.record(z.string(), z.unknown()).optional() });

export interface RepoRef {
  owner: string;
  name: string;
}

export function repoRef(repo: string): RepoRef | undefined {
  const [owner, name, ...rest] = repo.split("/");
  if (rest.length > 0 || !owner || !name) return undefined;
  return OWNER.test(owner) && NAME.test(name) ? { owner, name } : undefined;
}

function safe(value: string): string {
  if (!SAFE.test(value) || value.includes("..")) {
    throw new Error(`"${value}" is not safe to put in a sandbox command`);
  }
  return value;
}

export function branchOf(title: string, handoffId: string): string {
  const slug = title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .slice(0, BRANCH_SLUG_MAX)
    .replaceAll(/^-+|-+$/g, "");
  return `ta/${slug || "change"}-${handoffId.slice(-6)}`;
}

function paths(repo: RepoRef, handoffId: string): string {
  return [`repo="$HOME/Code/${safe(repo.name)}"`, `run="$HOME/Code/.runs/${safe(handoffId)}"`].join(
    "\n",
  );
}

export function prepareScript(repo: RepoRef, handoffId: string, branch: string): string {
  const url = `https://github.com/${safe(repo.owner)}/${safe(repo.name)}`;
  const ref = safe(branch);
  return [
    "set -e",
    paths(repo, handoffId),
    'mkdir -p "$HOME/Code/.runs"',
    `if [ ! -d "$repo/.git" ]; then git clone -q ${url} "$repo"; fi`,
    'git -C "$repo" fetch -q origin',
    'git -C "$repo" remote set-head origin -a >/dev/null 2>&1 || true',
    'base=$(git -C "$repo" symbolic-ref --short refs/remotes/origin/HEAD)',
    "base=${base#origin/}",
    'if [ ! -d "$run" ]; then',
    '  git -C "$repo" worktree prune',
    `  if git -C "$repo" show-ref --verify --quiet refs/heads/${ref}; then`,
    `    git -C "$repo" worktree add -q "$run" ${ref}`,
    "  else",
    `    git -C "$repo" worktree add -q "$run" -b ${ref} "origin/$base"`,
    "  fi",
    "fi",
    'echo "base=$base"',
    'echo "dir=$run"',
  ].join("\n");
}

export function setupScript(handoffId: string): string {
  return [
    "set -e",
    `cd "$HOME/Code/.runs/${safe(handoffId)}"`,
    "if [ -f .agents/setup ]; then",
    "  echo 'setup: .agents/setup'",
    "  if [ -x .agents/setup ]; then ./.agents/setup; else sh .agents/setup; fi",
    "elif [ -f pnpm-lock.yaml ]; then",
    "  echo 'setup: pnpm install'",
    "  pnpm install --frozen-lockfile",
    "elif [ -f package-lock.json ]; then",
    "  echo 'setup: npm ci'",
    "  npm ci",
    "else",
    "  echo 'setup: none'",
    "fi",
  ].join("\n");
}

export function probeScript(handoffId: string): string {
  return [
    `cd "$HOME/Code/.runs/${safe(handoffId)}" || exit 1`,
    'for f in .agents/check pnpm-lock.yaml; do [ -f "$f" ] && echo "has $f"; done',
    "echo ---",
    "cat package.json 2>/dev/null",
    "true",
  ].join("\n");
}

export function checkCommandOf(probe: string): string | null {
  const lines = probe.split("\n");
  const split = lines.indexOf("---");
  const head = split < 0 ? lines : lines.slice(0, split);
  const body = split < 0 ? "" : lines.slice(split + 1).join("\n");
  const has = new Set(
    head.filter((line) => line.startsWith("has ")).map((line) => line.slice(4).trim()),
  );
  if (has.has(".agents/check")) return ".agents/check";
  let scripts: Record<string, unknown>;
  try {
    scripts = parseJson("package.json", body, PACKAGE).scripts ?? {};
  } catch {
    return null;
  }
  const pm = has.has("pnpm-lock.yaml") ? "pnpm" : "npm";
  if (typeof scripts.verify === "string") return `${pm} run verify`;
  if (typeof scripts.test === "string" && !NPM_NO_TEST.test(scripts.test)) return `${pm} test`;
  return null;
}

const CHECK_RUNS: Record<string, string> = {
  ".agents/check": "if [ -x .agents/check ]; then ./.agents/check; else sh .agents/check; fi",
  "pnpm run verify": "pnpm run verify",
  "npm run verify": "npm run verify",
  "pnpm test": "pnpm test",
  "npm test": "npm test",
};

export const CHECK_TAIL_LINES = 200;

export function checkScript(handoffId: string, command: string): string {
  const run = CHECK_RUNS[command];
  if (!run) throw new Error(`"${command}" is not a check tiny-agents runs`);
  const id = safe(handoffId);
  return [
    `cd "$HOME/Code/.runs/${id}" || exit 1`,
    `log="$HOME/Code/.runs/${id}.check.log"`,
    `{ ${run}; } > "$log" 2>&1 && code=0 || code=$?`,
    `tail -n ${CHECK_TAIL_LINES} "$log"`,
    'exit "$code"',
  ].join("\n");
}

export function commitScript(handoffId: string, base: string): string {
  return [
    "set -e",
    `cd "$HOME/Code/.runs/${safe(handoffId)}"`,
    "git add -A",
    "if ! git diff --cached --quiet; then git commit -q -F -; fi",
    `echo "ahead=$(git rev-list --count origin/${safe(base)}..HEAD)"`,
  ].join("\n");
}

export function pushScript(handoffId: string, branch: string): string {
  return [
    "set -e",
    `cd "$HOME/Code/.runs/${safe(handoffId)}"`,
    `git push -q -u origin ${safe(branch)}`,
  ].join("\n");
}

export function openPullScript(repo: RepoRef, handoffId: string, branch: string): string {
  return [
    `cd "$HOME/Code/.runs/${safe(handoffId)}" || exit 1`,
    `gh pr list --repo ${safe(repo.owner)}/${safe(repo.name)} --head ${safe(branch)} --state open --json url --jq '.[0].url // ""'`,
  ].join("\n");
}

export function createPullScript(
  repo: RepoRef,
  handoffId: string,
  pull: { branch: string; base: string; title: string; draft: boolean },
): string {
  return [
    `cd "$HOME/Code/.runs/${safe(handoffId)}" || exit 1`,
    [
      "gh pr create",
      `--repo ${safe(repo.owner)}/${safe(repo.name)}`,
      `--head ${safe(pull.branch)}`,
      `--base ${safe(pull.base)}`,
      `--title ${shQuote(pull.title)}`,
      "--body-file -",
      ...(pull.draft ? ["--draft"] : []),
    ].join(" "),
  ].join("\n");
}

export function readyPullScript(url: string): string {
  return `gh pr ready ${shQuote(url)}`;
}

export function removeScript(repo: RepoRef, handoffId: string): string {
  const id = safe(handoffId);
  return [
    paths(repo, handoffId),
    'if [ -d "$run" ]; then git -C "$repo" worktree remove --force "$run" || exit 1; fi',
    'git -C "$repo" worktree prune 2>/dev/null',
    `rm -f "$HOME/Code/.runs/${id}.check.log"`,
    "true",
  ].join("\n");
}

export function valueOf(output: string, key: string): string | undefined {
  const line = output.split("\n").find((one) => one.startsWith(`${key}=`));
  return line?.slice(key.length + 1).trim() || undefined;
}

export function lastLines(text: string, count: number): string {
  return text.trimEnd().split("\n").slice(-count).join("\n");
}
