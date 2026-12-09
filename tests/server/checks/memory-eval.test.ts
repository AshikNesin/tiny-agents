import { describe, expect, it } from "vite-plus/test";
import { grade } from "../../../scripts/memory-eval.mjs";

describe("memory-eval grade", () => {
  it("passes only when every required word is in the answer", () => {
    const question = { all: ["pg-stg-07.internal", "6543"] };
    expect(grade(question, "It is PG-STG-07.internal on port 6543.", true)).toBe(true);
    expect(grade(question, "It is pg-stg-07.internal.", true)).toBe(false);
  });

  it("matches a count as a whole word and refuses a wrong one", () => {
    const question = { any: ["2", "two", "twice"], none: ["3", "three"] };
    expect(grade(question, "It failed twice.", false)).toBe(true);
    expect(grade(question, "It failed 2 times.", false)).toBe(true);
    expect(grade(question, "It failed 12 times.", false)).toBe(false);
    expect(grade(question, "2 on staging, 3 in total.", false)).toBe(false);
  });

  it("fails a question that should not search when the bot searched", () => {
    const question = { all: ["51"], searched: false };
    expect(grade(question, "51", false)).toBe(true);
    expect(grade(question, "51", true)).toBe(false);
  });

  it("fails a question whose expected answer could not be worked out", () => {
    expect(grade({ all: null }, "Tidewater", false)).toBe(false);
  });
});
