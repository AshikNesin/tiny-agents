import { readFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

export const DURATIONS_FILE = "tests/durations.json";
export const MAX_TIMEOUT_SHARE = 0.5;
export const RECORDED_TIMEOUT_SHARE = 0.25;

export const WAITS_OUT_ITS_TIMEOUT = new Map([
  [
    "tests/server/until.test.ts > until > gives up before the test's own timeout, naming the wait",
    "proves until() stops just before the test's own timeout",
  ],
  [
    "tests/client/lib/wait-budget.test.tsx > still gives up before the test's own timeout, naming what it waited for",
    "proves findBy stops just before the test's own timeout",
  ],
]);

export function tightTests(tests, share = MAX_TIMEOUT_SHARE, allowed = WAITS_OUT_ITS_TIMEOUT) {
  return Object.entries(tests)
    .filter(([name]) => !allowed.has(name))
    .filter(([, { ms, timeoutMs }]) => timeoutMs > 0 && ms > timeoutMs * share)
    .map(([name, { ms, timeoutMs }]) => ({ name, ms, timeoutMs }))
    .sort((a, b) => b.ms / b.timeoutMs - a.ms / a.timeoutMs || a.name.localeCompare(b.name));
}

export function describeTight(tight, share = MAX_TIMEOUT_SHARE) {
  const lines = tight.map(
    ({ name, ms, timeoutMs }) =>
      `  ${name}\n    took ${ms} ms of its ${timeoutMs} ms timeout (${Math.round((100 * ms) / timeoutMs)}%)`,
  );
  return [
    `${tight.length} test(s) use more than ${share * 100}% of their timeout in ${DURATIONS_FILE}:`,
    ...lines,
    "",
    "A loaded runner runs them several times slower, so they time out there and pass alone.",
    "Cut the work the test waits on: one sandbox command instead of one per item, test-strength",
    "hashing (passwordIterations in packages/core/src/config.ts), sockets with Nagle off",
    "(setNoDelay in packages/sandbox-sdk/src/ssh/connection.ts), awaiting the finishing event instead",
    "of a sleep, and no fixed deadline shorter than the test's own.",
    "Raise a timeout only when the work is genuinely that long, and say why in the commit.",
    "Then run `pnpm test:durations` and commit tests/durations.json.",
  ].join("\n");
}

function main() {
  const { tests = {} } = JSON.parse(readFileSync(DURATIONS_FILE, "utf8"));
  const tight = tightTests(tests);
  if (tight.length === 0) {
    console.log(`Every recorded test runs within ${MAX_TIMEOUT_SHARE * 100}% of its timeout.`);
    return;
  }
  console.error(describeTight(tight));
  process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
