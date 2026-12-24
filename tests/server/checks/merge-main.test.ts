import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

const SCRIPT = path.join(process.cwd(), "scripts", "check-merge-main.mjs");
const JOURNAL = "apps/web/drizzle/meta/_journal.json";
const VERSIONS = "mobile/android/version.properties";
const MOBILE_PACKAGE = "mobile/package.json";
const ACTIVITY = "mobile/android/app/src/main/java/Main.kt";
const OTHER = "mobile/android/app/src/main/java/Other.kt";
const NOTE = "mobile/.changeset/pause-voice-notes.md";
const WAITING = "mobile/.changeset/waiting.md";

const GIT_IDENTITY = [
  ["-c", "user.name=Dev"],
  ["-c", "user.email=dev@example.com"],
  ["-c", "commit.gpgsign=false"],
  ["-c", "core.hooksPath=/dev/null"],
].flat();

type Files = Record<string, string | null>;

const journal = (...tags: string[]) =>
  `${JSON.stringify({ version: "7", entries: tags.map((tag, idx) => ({ idx, tag })) }, null, 2)}\n`;
const versions = (name: string, code: number) => `VERSION_NAME=${name}\nVERSION_CODE=${code}\n`;
const mobilePackage = (version: string) => `${JSON.stringify({ name: "groot-mobile", version })}\n`;
const note = (release: string) => `---\n${release}---\n\nVoice notes can be paused.\n`;

const BASE: Files = {
  "README.md": "# tiny-agents\n\nIntro.\n\nUsage.\n",
  [JOURNAL]: journal("0000_init", "0023_notes"),
  [VERSIONS]: versions("0.9.0", 16),
  [MOBILE_PACKAGE]: mobilePackage("0.9.0"),
  [ACTIVITY]: "class Main\n",
  "mobile/.changeset/README.md": "# Changesets\n",
  [WAITING]: note("groot-mobile: patch\n"),
};

function write(dir: string, files: Files) {
  for (const [rel, body] of Object.entries(files)) {
    if (body === null) {
      rmSync(path.join(dir, rel));
      continue;
    }
    mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), body);
  }
}

function runGate({ main = {}, branch }: { main?: Files; branch: Files }) {
  const dir = mkdtempSync(path.join(tmpdir(), "merge-main-"));
  const git = (...args: string[]) =>
    execFileSync("git", [...GIT_IDENTITY, ...args], { cwd: dir, encoding: "utf8" }).trim();
  try {
    write(dir, BASE);
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    git("checkout", "-q", "-b", "branch");
    write(dir, branch);
    git("add", "-A");
    git("commit", "-q", "-m", "branch");
    git("checkout", "-q", "main");
    if (Object.keys(main).length > 0) {
      write(dir, main);
      git("add", "-A");
      git("commit", "-q", "-m", "main moves on");
    }
    git("update-ref", "refs/remotes/origin/main", "main");
    git("checkout", "-q", "branch");
    const run = spawnSync("node", [SCRIPT, "--root", dir, "--base", "origin/main"], {
      encoding: "utf8",
    });
    return { status: run.status, out: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("check-merge-main", () => {
  it("fails two branches that took the same migration number, naming the file and the fix", () => {
    const { status, out } = runGate({
      main: { [JOURNAL]: journal("0000_init", "0023_notes", "0024_tags") },
      branch: { [JOURNAL]: journal("0000_init", "0023_notes", "0024_pins") },
    });
    expect(status).toBe(1);
    expect(out).toContain(`  ${JOURNAL}\n`);
    expect(out).toContain("git fetch origin main && git merge origin/main");
    expect(out).toContain("pnpm db:generate");
  });

  it("passes a branch that merges cleanly with a main that moved on", () => {
    const { status, out } = runGate({
      main: { "README.md": "# tiny-agents\n\nIntro, longer.\n\nUsage.\n" },
      branch: { "README.md": "# tiny-agents\n\nIntro.\n\nUsage, longer.\n" },
    });
    expect(out).not.toContain("conflict");
    expect(status).toBe(0);
  });

  it("fails an Android change with no release note, and prints the note to add", () => {
    const { status, out } = runGate({ branch: { [ACTIVITY]: "class Main {}\n" } });
    expect(status).toBe(1);
    expect(out).toContain("changes mobile/android/ without a release note in mobile/.changeset/");
    expect(out).toContain('---\n"groot-mobile": patch\n---\n');
  });

  it("passes two Android branches one after the other, each with its own note and no version", () => {
    const { status, out } = runGate({
      main: {
        [OTHER]: "class Other\n",
        "mobile/.changeset/drawer.md": note("groot-mobile: patch\n"),
      },
      branch: { [ACTIVITY]: "class Main {}\n", [NOTE]: note('"groot-mobile": minor\n') },
    });
    expect(out).toBe("merge-main: HEAD merges cleanly with origin/main\n");
    expect(status).toBe(0);
  });

  it("passes an Android change whose note says it releases nothing", () => {
    const { status } = runGate({
      branch: { [ACTIVITY]: "class Main {}\n", [NOTE]: "---\n---\n" },
    });
    expect(status).toBe(0);
  });

  it("fails a note that names another package, which would stop the release", () => {
    const { status, out } = runGate({
      branch: { [ACTIVITY]: "class Main {}\n", [NOTE]: note('"tiny-agents": patch\n') },
    });
    expect(status).toBe(1);
    expect(out).toContain(`${NOTE} is not a note the release can read`);
  });

  it.each([
    ["adds a note whose closing line has text", NOTE, '---\n"groot-mobile": patch\n--- Paused.\n'],
    ["breaks a note that main already has", WAITING, note("groot-mobile: big\n")],
  ])("fails a branch that %s, which would stop the release", (_, file, body) => {
    const { status, out } = runGate({ branch: { [file]: body } });
    expect(status).toBe(1);
    expect(out).toContain("The release cannot read every note in mobile/.changeset/");
    expect(out).toContain(`This branch changes: ${file}.`);
  });

  it("fails a note in a subfolder, which the release never reads", () => {
    const nested = "mobile/.changeset/voice/pause.md";
    const { status, out } = runGate({
      branch: { [ACTIVITY]: "class Main {}\n", [nested]: note("groot-mobile: patch\n") },
    });
    expect(status).toBe(1);
    expect(out).toContain(`The release does not read ${nested}`);
    expect(out).toContain("without a release note");
  });

  it("passes the release itself, which uses up the notes and raises the version", () => {
    const { status } = runGate({
      branch: {
        [WAITING]: null,
        [VERSIONS]: versions("0.9.1", 17),
        [MOBILE_PACKAGE]: mobilePackage("0.9.1"),
      },
    });
    expect(status).toBe(0);
  });

  it.each([
    ["lowers VERSION_CODE", versions("0.9.0", 9), "from 16 to 9"],
    [
      "deletes the VERSION_CODE line",
      "VERSION_NAME=0.9.0\n",
      "without a whole-number VERSION_CODE",
    ],
    ["deletes the version file", null, "without a whole-number VERSION_CODE"],
    [
      "raises VERSION_CODE by hand",
      versions("0.9.0", 17),
      "from 0.9.0 (16) to 0.9.0 (17) without using up",
    ],
    [
      "adds a second VERSION_CODE line, which the build would use",
      `${versions("0.9.0", 16)}VERSION_CODE=50\n`,
      "leaves 2 lines that set VERSION_CODE",
    ],
    [
      "adds a second VERSION_NAME line in the spaced form Gradle also reads",
      `${versions("0.9.0", 16)}VERSION_NAME = 0.9.5\n`,
      "leaves 2 lines that set VERSION_NAME",
    ],
  ])("fails an Android branch that has its note but %s", (_, body, reason) => {
    const { status, out } = runGate({
      branch: {
        [ACTIVITY]: "class Main {}\n",
        [NOTE]: note("groot-mobile: patch\n"),
        [VERSIONS]: body,
      },
    });
    expect(status).toBe(1);
    expect(out).toContain(reason);
    expect(out).toContain(`Put back origin/main's VERSION_NAME and VERSION_CODE in ${VERSIONS}`);
  });

  it("passes an Android branch that started before the last release", () => {
    const { status, out } = runGate({
      main: {
        [WAITING]: null,
        [VERSIONS]: versions("0.9.1", 17),
        [MOBILE_PACKAGE]: mobilePackage("0.9.1"),
      },
      branch: { [ACTIVITY]: "class Main {}\n", [NOTE]: note("groot-mobile: patch\n") },
    });
    expect(out).toBe("merge-main: HEAD merges cleanly with origin/main\n");
    expect(status).toBe(0);
  });

  it("fails a mobile/package.json version that differs from VERSION_NAME", () => {
    const { status, out } = runGate({ branch: { [MOBILE_PACKAGE]: mobilePackage("0.10.0") } });
    expect(status).toBe(1);
    expect(out).toContain(
      `${MOBILE_PACKAGE} version is 0.10.0 but ${VERSIONS} VERSION_NAME is 0.9.0`,
    );
  });
});
