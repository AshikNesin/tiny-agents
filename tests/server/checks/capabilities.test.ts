import { describe, expect, it } from "vite-plus/test";
import { capable } from "../../capabilities";

const lacksFlock = (name: string) => name !== "flock";

describe("a test's machine capabilities", () => {
  it("skips off CI when the machine lacks one, saying what it lacks", () => {
    const warned: string[] = [];
    expect(
      capable(["flock", "setsid"], { ci: false, probe: lacksFlock, warn: (l) => warned.push(l) }),
    ).toBe(false);
    expect(warned).toEqual([
      "Skipping tests that need util-linux flock on PATH: this machine lacks it (tests/capabilities.ts).",
    ]);
  });

  it("never skips on CI: a missing capability fails the file instead", () => {
    const warned: string[] = [];
    expect(() =>
      capable(["flock"], { ci: true, probe: lacksFlock, warn: (l) => warned.push(l) }),
    ).toThrow(
      "CI lacks util-linux flock on PATH. Install it in the runner image: tests never skip on CI (tests/capabilities.ts).",
    );
    expect(warned).toEqual([]);
  });

  it("runs the test when the machine has everything it needs", () => {
    const warned: string[] = [];
    expect(
      capable(["setsid", "python3"], { ci: true, probe: lacksFlock, warn: (l) => warned.push(l) }),
    ).toBe(true);
    expect(warned).toEqual([]);
  });
});
