import { describe, expect, it } from "vite-plus/test";
import {
  LiveTranscript,
  wordsText,
} from "../../../../apps/web/src/core-plugins/dictation/server/tinyasr.text";

describe("TinyASR words as text", () => {
  it("puts a space before each word unless it joins the one before", () => {
    expect(wordsText([{ text: "Hello," }, { text: "world." }])).toBe("Hello, world.");
    expect(wordsText([{ text: "ស្រ" }, { text: "លាញ់", join: true }, { text: "ខ្ញុំ" }])).toBe("ស្រលាញ់ ខ្ញុំ");
    expect(wordsText([{ text: "again" }], "Hello")).toBe(" again");
    expect(wordsText([{ text: "One." }, { text: "\n\n", join: true }, { text: "Two." }])).toBe(
      "One.\n\nTwo.",
    );
  });

  it("keeps final words and shows the open ones after them until they settle", () => {
    const live = new LiveTranscript();
    expect(
      live.apply([{ type: "partial", open: [{ text: "ask" }], tail: [{ text: "not" }] }]),
    ).toEqual({ committed: "", tentative: "ask not" });
    expect(
      live.apply([
        { type: "commit", words: [{ text: "Ask" }, { text: "not." }] },
        { type: "partial", open: [], tail: [{ text: "what" }] },
        { type: "eou", at: 1.2, p: 0.3 },
      ]),
    ).toEqual({ committed: "Ask not.", tentative: " what" });
    expect(live.apply([{ type: "commit", words: [{ text: "What" }, { text: "your" }] }])).toEqual({
      committed: "Ask not. What your",
      tentative: "",
    });
    expect(live.text).toBe("Ask not. What your");
  });

  it("takes a full-context replacement over everything committed before", () => {
    const live = new LiveTranscript();
    live.apply([{ type: "commit", words: [{ text: "the" }, { text: "fooded" }] }]);
    live.apply([{ type: "replace", words: [{ text: "They" }, { text: "forwarded." }] }]);
    expect(live.text).toBe("They forwarded.");
  });
});
