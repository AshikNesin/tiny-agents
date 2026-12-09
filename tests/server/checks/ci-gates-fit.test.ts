import { describe, expect, it } from "vite-plus/test";
import { scaledBudget } from "../../../scripts/ci-budget.mjs";
import { gates, pool } from "../../../scripts/gates.mjs";

const GIB = 1024 ** 3;

async function peak(list: { gib?: number }[], limit: number, memory?: number) {
  let running = 0;
  let most = 0;
  const results = await pool(
    list,
    limit,
    async (item: { gib?: number }) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return item.gib;
    },
    memory,
  );
  return { most, results };
}

describe("the gate pool", () => {
  it("runs heavy gates in turn when they do not fit in memory together", async () => {
    const list = [{ gib: 2.5 }, { gib: 2 }, { gib: 1.25 }];
    expect(await peak(list, 4, 3 * GIB)).toEqual({ most: 1, results: [2.5, 2, 1.25] });
  });

  it("runs them together on a machine with room", async () => {
    const list = [{ gib: 2.5 }, { gib: 2 }, { gib: 1.25 }];
    expect((await peak(list, 4, 12 * GIB)).most).toBe(3);
  });

  it("always runs a gate larger than the memory share", async () => {
    expect((await peak([{ gib: 8 }], 2, GIB)).results).toEqual([8]);
  });

  it("weighs every typecheck that runs tsc on a whole program", () => {
    const tsc = gates.filter(
      (gate) => typeof gate.run === "string" && gate.run.includes("--incremental"),
    );
    expect(tsc.length).toBeGreaterThan(0);
    for (const gate of tsc) expect(gate.gib, gate.name).toBeGreaterThan(0.25);
  });
});

describe("CI budgets", () => {
  it("scale by half again on self-hosted runners only", () => {
    expect(scaledBudget(40, { RUNNER_ENVIRONMENT: "self-hosted" })).toBe(60);
    expect(scaledBudget(5, { RUNNER_ENVIRONMENT: "self-hosted" })).toBe(8);
    expect(scaledBudget(40, { RUNNER_ENVIRONMENT: "github-hosted" })).toBe(40);
    expect(scaledBudget(40, {})).toBe(40);
  });
});
