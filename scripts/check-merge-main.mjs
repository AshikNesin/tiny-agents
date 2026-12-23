import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { readChangesets } from "@changesets/read";
import { mergeBase } from "./lib/merge-base.mjs";

const MIGRATIONS_DIR = "apps/web/drizzle/";
const ANDROID_DIR = "mobile/android/";
const VERSIONS = "mobile/android/version.properties";
const MOBILE_PACKAGE = "mobile/package.json";
const NOTES_DIR = "mobile/.changeset/";
const NOTE_HELP = `A note is ${NOTES_DIR}<any-name>.md with these lines, minor for a feature and patch for a fix (the two --- lines alone when the app itself does not change):
---
"groot-mobile": patch
---

What changed, for the changelog.`;

const { values } = parseArgs({
  options: { base: { type: "string", default: "origin/main" }, root: { type: "string" } },
});
const ref = values.base;
const root = values.root ?? process.cwd();
const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
const base = mergeBase(ref, root);
const merge = git("merge-tree", "--write-tree", "--name-only", "--no-messages", ref, "HEAD");

function updateCommand() {
  const slash = ref.indexOf("/");
  if (slash === -1) return `git merge ${ref}`;
  return `git fetch ${ref.slice(0, slash)} ${ref.slice(slash + 1)} && git merge ${ref}`;
}

function conflictProblems() {
  if (merge.status === 0) return [];
  if (merge.status !== 1) return [`git merge-tree ${ref} HEAD failed: ${merge.stderr.trim()}`];
  const files = merge.stdout.split("\n").slice(1).filter(Boolean);
  const lines = [
    `This branch conflicts with ${ref} in:`,
    ...files.map((file) => `  ${file}`),
    `Merge it now: \`${updateCommand()}\`, then resolve each file.`,
  ];
  if (files.some((file) => file.startsWith(MIGRATIONS_DIR))) {
    lines.push(
      `For a migration number taken on both sides, keep ${ref}'s migrations, delete this branch's, and rerun \`pnpm db:generate\`.`,
    );
  }
  if (files.includes(VERSIONS)) {
    lines.push(
      `For ${VERSIONS}, ${MOBILE_PACKAGE} and mobile/CHANGELOG.md, keep ${ref}'s version lines: the release writes them.`,
    );
  }
  return lines;
}

const property = (text, key) => new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1]?.trim();

const linesNaming = (text, key) =>
  text.split(/[\r\n]+/).filter((line) => !/^\s*#/.test(line) && line.includes(key)).length;

const changedFiles = (...args) =>
  git("diff", "--name-only", "--no-renames", "-z", ...args)
    .stdout.split("\0")
    .filter(Boolean);

function versionsAt(tree) {
  const file = git("show", `${tree}:${VERSIONS}`);
  if (file.status !== 0) return null;
  return {
    name: property(file.stdout, "VERSION_NAME"),
    code: /^VERSION_CODE=(\d+)\s*$/m.exec(file.stdout)?.[1],
    repeated: ["VERSION_NAME", "VERSION_CODE"]
      .map((key) => ({ key, count: linesNaming(file.stdout, key) }))
      .filter(({ count }) => count > 1),
  };
}

function versionProblems() {
  const onMain = versionsAt(ref);
  if (merge.status !== 0 || !onMain) return [];
  const merged = versionsAt(merge.stdout.split("\n")[0]);
  const putBack = `Put back ${ref}'s VERSION_NAME and VERSION_CODE in ${VERSIONS} and its version in ${MOBILE_PACKAGE}.`;
  if (!merged?.code) {
    return [
      `Merging this branch leaves ${VERSIONS} without a whole-number VERSION_CODE, so the release would stop. ${putBack}`,
    ];
  }
  if (merged.repeated.length > 0) {
    return merged.repeated.map(
      ({ key, count }) =>
        `Merging this branch leaves ${count} lines that set ${key} in ${VERSIONS}. The build uses the last one and this check reads the first, so keep exactly one. ${putBack}`,
    );
  }
  if (Number(merged.code) < Number(onMain.code)) {
    return [
      `Merging this branch lowers VERSION_CODE in ${VERSIONS} from ${onMain.code} to ${merged.code}, and the release hub refuses a code it already has. ${putBack}`,
    ];
  }
  if (merged.code === onMain.code && merged.name === onMain.name) return [];
  if (changedFiles("--diff-filter=D", base, "--", `${NOTES_DIR}*.md`).length > 0) return [];
  return [
    `This branch changes ${VERSIONS} from ${onMain.name} (${onMain.code}) to ${merged.name} (${merged.code}) without using up a note in ${NOTES_DIR}. Only the release writes these (pnpm changeset:version, ADR 0151). ${putBack}`,
  ];
}

async function noteProblems(packageName) {
  const touched = changedFiles(base, "--", ANDROID_DIR, `:(exclude)${VERSIONS}`);
  const added = changedFiles("--diff-filter=A", base, "--", `${NOTES_DIR}*.md`);
  let notes;
  try {
    notes = await readChangesets(path.join(root, "mobile"));
  } catch (error) {
    const edited = changedFiles("--diff-filter=d", base, "--", `${NOTES_DIR}*.md`);
    return [
      `The release cannot read every note in ${NOTES_DIR}, so it would stop, the web's too. This branch changes: ${edited.join(", ") || "none of them"}.\n${error.message}\n${NOTE_HELP}`,
    ];
  }
  const fileOf = (note) => `${NOTES_DIR}${note.id}.md`;
  const read = new Set(notes.map(fileOf));
  const problems = notes
    .filter((note) => note.releases.some((release) => release.name !== packageName))
    .map(
      (note) =>
        `${fileOf(note)} is not a note the release can read: it names another package. ${NOTE_HELP}`,
    );
  const unread = added.filter((file) => !read.has(file));
  if (unread.length > 0) {
    problems.push(
      `The release does not read ${unread.join(", ")}: a note sits directly in ${NOTES_DIR}, under a name of its own.`,
    );
  }
  if (touched.length > 0 && unread.length === added.length) {
    problems.push(
      `This branch changes ${ANDROID_DIR} without a release note in ${NOTES_DIR}, so no release would carry it. ${NOTE_HELP}`,
    );
  }
  return problems;
}

async function androidProblems() {
  const versionsFile = path.join(root, VERSIONS);
  const packageFile = path.join(root, MOBILE_PACKAGE);
  if (!existsSync(versionsFile) || !existsSync(packageFile)) return [];
  const { name: packageName, version } = JSON.parse(readFileSync(packageFile, "utf8"));
  const name = property(readFileSync(versionsFile, "utf8"), "VERSION_NAME");
  const problems = await noteProblems(packageName);
  if (version === name) return problems;
  return [
    `${MOBILE_PACKAGE} version is ${version} but ${VERSIONS} VERSION_NAME is ${name}. The release writes both (pnpm changeset:version): put back ${ref}'s two lines.`,
    ...problems,
  ];
}

const problems = [...conflictProblems(), ...versionProblems(), ...(await androidProblems())];
if (problems.length === 0) {
  console.log(`merge-main: HEAD merges cleanly with ${ref}`);
  process.exit(0);
}
for (const line of problems) console.error(line);
process.exit(1);
