import { describe, expect, it } from "vite-plus/test";
import { clip, errorText, oneLine } from "../../../packages/std/src/index";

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

describe("errorText", () => {
  it("gives an error's message, and anything else as a string", () => {
    expect(errorText(new Error("The disk is full."))).toBe("The disk is full.");
    expect(errorText(new TypeError("Not a number."))).toBe("Not a number.");
    expect(errorText("plain words")).toBe("plain words");
    expect(errorText(404)).toBe("404");
    expect(errorText(undefined)).toBe("undefined");
    expect(errorText({ code: 1 })).toBe("[object Object]");
  });
});
