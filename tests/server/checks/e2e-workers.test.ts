import { afterEach, describe, expect, it } from "vite-plus/test";
import { ciWorkers } from "../../../playwright.config";

describe("e2e workers", () => {
  const ci = process.env.CI;
  afterEach(() => {
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;
  });

  it("runs one browser at a time on a 2-CPU runner and on a developer's machine", () => {
    process.env.CI = "1";
    expect(ciWorkers(2)).toBe(1);
    delete process.env.CI;
    expect(ciWorkers(10)).toBe(1);
  });

  it("runs up to three at a time on CI's larger runners", () => {
    process.env.CI = "1";
    expect(ciWorkers(4)).toBe(2);
    expect(ciWorkers(10)).toBe(3);
    expect(ciWorkers(16)).toBe(3);
  });
});
