import { describe, expect, it } from "vite-plus/test";
import {
  spliceTranscript,
  toPcm16,
} from "../../../apps/web/src/core-plugins/dictation/web/dictation";

describe("spliceTranscript", () => {
  it("puts the spoken words at the caret with spaces around them", () => {
    expect(spliceTranscript("Fix the", "login bug", "today")).toEqual({
      text: "Fix the login bug today",
      caret: 17,
    });
  });

  it("adds no space before punctuation or into an empty composer", () => {
    expect(spliceTranscript("", "Hello there", ".")).toEqual({ text: "Hello there.", caret: 11 });
  });
});

describe("toPcm16", () => {
  it("averages 48 kHz samples down to 16 kHz signed 16-bit", () => {
    const input = new Float32Array([0.5, 0.5, 0.5, -1, -1, -1, 2, 2, 2]);
    expect([...toPcm16(input, 48_000, 16_000)]).toEqual([16384, -32767, 32767]);
  });
});
