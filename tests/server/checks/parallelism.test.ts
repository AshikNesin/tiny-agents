import { describe, expect, it } from "vite-plus/test";
import { parallelism } from "../../../scripts/lib/parallelism.mjs";

const GIB = 1024 ** 3;

describe("parallelism", () => {
  it("lets memory, not the CPU count, cap a 4 vCPU 8 GB runner", () => {
    expect(parallelism(1, 3, 4, 8 * GIB)).toBe(2);
    expect(parallelism(2, 1.5, 4, 8 * GIB)).toBe(5);
  });

  it("keeps the CPU count on a 4 vCPU 16 GB runner", () => {
    expect(parallelism(1, 3, 4, 16 * GIB)).toBe(4);
    expect(parallelism(2, 1.5, 4, 16 * GIB)).toBe(8);
  });

  it("runs one at a time when even one does not fit", () => {
    expect(parallelism(1, 3, 4, 2 * GIB)).toBe(1);
  });
});
