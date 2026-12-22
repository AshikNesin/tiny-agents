import { describe, expect, it } from "vite-plus/test";
import { clip, oneLine } from "../../../packages/std/src/index";

describe("oneLine", () => {
  it("joins lines and runs of space into single spaces and trims the ends", () => {
    expect(oneLine("  Run the\n\n bot-avatar\t tests ")).toBe("Run the bot-avatar tests");
    expect(oneLine(" \n ")).toBe("");
  });
});

describe("clip", () => {
  it("leaves text that fits alone", () => {
    expect(clip("abcde", 5)).toBe("abcde");
  });

  it("cuts longer text so the ellipsis is the last of the allowed characters", () => {
    expect(clip("abcdef", 5)).toBe("abcd…");
  });

  it("drops the space the cut would leave before the ellipsis", () => {
    expect(clip("abc defgh", 5)).toBe("abc…");
  });
});
