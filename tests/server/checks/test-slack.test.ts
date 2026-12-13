import { describe, expect, it } from "vite-plus/test";
import { describeTight, tightTests } from "../../../scripts/check-test-slack.mjs";

const recorded = {
  "tests/server/a.test.ts > logs in twenty times": { ms: 3207, timeoutMs: 5000 },
  "tests/server/b.test.ts > clones a repository": { ms: 2400, timeoutMs: 5000 },
  "tests/server/c.test.ts > drives real Chromium": { ms: 10003, timeoutMs: 20000 },
  "tests/server/d.test.ts > waits out its whole timeout": { ms: 805, timeoutMs: 1000 },
};

describe("the test slack gate", () => {
  it("names each test that used more than half its timeout, the tightest first", () => {
    expect(tightTests(recorded)).toEqual([
      { name: "tests/server/d.test.ts > waits out its whole timeout", ms: 805, timeoutMs: 1000 },
      { name: "tests/server/a.test.ts > logs in twenty times", ms: 3207, timeoutMs: 5000 },
      { name: "tests/server/c.test.ts > drives real Chromium", ms: 10003, timeoutMs: 20000 },
    ]);
  });

  it("passes tests with room to spare, and ones recorded without a timeout", () => {
    expect(
      tightTests({
        "tests/server/b.test.ts > clones a repository": { ms: 2400, timeoutMs: 5000 },
        "tests/server/e.test.ts > has no timeout": { ms: 9000, timeoutMs: 0 },
      }),
    ).toEqual([]);
  });

  it("skips a test that exists to wait out its own timeout", () => {
    const allowed = new Map([
      ["tests/server/d.test.ts > waits out its whole timeout", "proves the wait's bound"],
    ]);
    expect(tightTests(recorded, 0.5, allowed).map((test) => test.name)).toEqual([
      "tests/server/a.test.ts > logs in twenty times",
      "tests/server/c.test.ts > drives real Chromium",
    ]);
  });

  it("says which test, how tight, and what to cut instead of raising the timeout", () => {
    const message = describeTight(tightTests(recorded));
    expect(message).toContain("tests/server/a.test.ts > logs in twenty times");
    expect(message).toContain("took 3207 ms of its 5000 ms timeout (64%)");
    expect(message).toContain("Cut the work the test waits on");
    expect(message).toContain("pnpm test:durations");
  });
});
