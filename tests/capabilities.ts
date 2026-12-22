import { spawnSync } from "node:child_process";
import { chromiumPath, openChromiumPath } from "./chromium";
import { desktopPython } from "./desktop-python";

const bash = (script: string) =>
  spawnSync("bash", ["-c", script], { stdio: "ignore" }).status === 0;

const CAPABILITIES = {
  "bash-4": {
    what: "bash 4 or newer first on PATH (macOS ships 3.2, which leaks a closed lock fd into children)",
    probe: () => bash('[ "${BASH_VERSINFO[0]}" -ge 4 ]'),
  },
  flock: { what: "util-linux flock on PATH", probe: () => bash("type -P flock") },
  setsid: { what: "util-linux setsid on PATH", probe: () => bash("type -P setsid") },
  getent: { what: "getent on PATH", probe: () => bash("type -P getent") },
  "gnu-find": {
    what: "GNU find, for -printf",
    probe: () => bash("find / -maxdepth 0 -printf ''"),
  },
  "gnu-chmod": {
    what: "GNU chmod, which takes -- after the mode",
    probe: () => bash('f="$(mktemp)" && chmod 600 -- "$f"; ok=$?; rm -f "$f"; exit $ok'),
  },
  python3: { what: "python3 on PATH", probe: () => bash("type -P python3") },
  tmux: { what: "tmux on PATH", probe: () => bash("type -P tmux") },
  chromium: {
    what: "Chromium or Chrome (pnpm exec playwright install chromium)",
    probe: () => chromiumPath !== undefined,
  },
  "open-chromium": {
    what: "Chromium, which loads unpacked extensions as Chrome no longer does (pnpm exec playwright install chromium)",
    probe: () => openChromiumPath !== undefined,
  },
  "x-desktop": {
    what: "an X desktop with GTK Python (the apt packages in .github/actions/setup)",
    probe: () => desktopPython !== undefined,
  },
} satisfies Record<string, { what: string; probe: () => boolean }>;

export type Capability = keyof typeof CAPABILITIES;

export function capable(
  needs: readonly Capability[],
  machine: { ci: boolean; probe: (name: Capability) => boolean; warn: (line: string) => void },
): boolean {
  const missing = needs.filter((name) => !machine.probe(name));
  if (missing.length === 0) return true;
  const lacking = missing.map((name) => CAPABILITIES[name].what).join("; ");
  if (machine.ci) {
    throw new Error(
      `CI lacks ${lacking}. Install it in the runner image: tests never skip on CI (tests/capabilities.ts).`,
    );
  }
  machine.warn(
    `Skipping tests that need ${lacking}: this machine lacks it (tests/capabilities.ts).`,
  );
  return false;
}

const probed = new Map<Capability, boolean>();
const told = new Set<string>();

export function has(...needs: Capability[]): boolean {
  return capable(needs, {
    ci: Boolean(process.env.CI),
    probe: (name) => {
      if (!probed.has(name)) probed.set(name, CAPABILITIES[name].probe());
      return probed.get(name)!;
    },
    warn: (line) => {
      if (told.has(line)) return;
      told.add(line);
      process.stderr.write(`${line}\n`);
    },
  });
}
