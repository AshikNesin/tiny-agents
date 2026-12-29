import { describe, expect, it } from "vite-plus/test";
import type { AgentRuntime, ChatEvent, ChatMessage } from "@tiny-agents/agent";
import {
  applyChatEvents,
  freshChatWatch,
  hushReplies,
  type ChatWatchSink,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.observer";
import { speakableText } from "../../../../apps/web/src/core-plugins/calls/server/calls.speakable";
import { formatSpokenAnswer } from "../../../../apps/web/src/core-plugins/calls/server/calls.text";
import {
  hasRealWords,
  isCancelCommand,
  isSurelyOwner,
  isHushCommand,
  isOnlyEcho,
  withoutEcho,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.turns";
import { createPcmResampler } from "../../../../apps/web/src/core-plugins/calls/server/pcm-resampler";

describe("Markdown turned into speech", () => {
  it.each([
    ["**Done.** I moved `notes.md`.", "Done. I moved notes.md."],
    ["## Plan\n- call Sam\n- book *lunch*", "Plan. call Sam. book lunch."],
    ["See [the guide](https://x.test/a?b=1).", "See the guide."],
    ["It is at https://x.test/a/b now", "It is at a link now"],
    ["snake_case and 2 * 3 * 4 stay", "snake_case and 2 * 3 * 4 stay"],
    ["Before\n```\nrm -rf x\n```\nafter", "Before after"],
    ["Totals:\n| a | b |\n|---|---|\n| 1 | 2 |", "Totals:"],
  ])("reads %j as %j", (markdown, spoken) => {
    expect(speakableText(markdown)).toBe(spoken);
  });

  it("points to the chat when it left code or a table out", () => {
    expect(formatSpokenAnswer("Run this:\n```\nls\n```", false)).toBe(
      "Run this: The details are in the chat.",
    );
  });
});

describe("a reply read aloud while it streams", () => {
  function watch() {
    const said: string[] = [];
    const state = {
      ...freshChatWatch(),
      callId: "c1",
      conversationId: "1",
      activeDelegationId: undefined,
      baselineLoaded: true,
    };
    const sink: ChatWatchSink = {
      say: (text) => said.push(text),
      note: () => {},
      setActivity: () => {},
      setBusy: () => {},
      consumeCancelAnnouncement: () => false,
      now: () => 0,
      progressThrottleMs: 0,
      readsVerbatim: () => true,
    };
    const runtime = { listCapabilities: () => [] } as unknown as AgentRuntime;
    const apply = (...events: ChatEvent[]) => applyChatEvents(state, events, runtime, sink);
    const live = { id: "live", role: "assistant", text: "", status: "streaming" } as ChatMessage;
    apply({ type: "upsert", message: live });
    return { said, state, apply, live };
  }

  it("speaks each sentence once, as soon as it is complete", () => {
    const { said, apply, live } = watch();
    apply({ type: "delta", id: "live", text: "It rains at 3.5 mm. Take a" });
    expect(said).toEqual(["It rains at 3.5 mm."]);
    apply({ type: "delta", id: "live", text: " coat" });
    expect(said).toHaveLength(1);
    const text = "It rains at 3.5 mm. Take a coat\n\nMore detail.";
    apply(
      { type: "remove", id: "live" },
      { type: "upsert", message: { ...live, id: "m1", text, status: "done" } },
    );
    expect(said).toEqual(["It rains at 3.5 mm.", "Take a coat", "The details are in the chat."]);
  });

  it("says nothing more of a reply the owner cut off", () => {
    const { said, state, apply } = watch();
    apply({ type: "delta", id: "live", text: "First point. Second" });
    hushReplies(state);
    apply({ type: "delta", id: "live", text: " point. Third point.\n\nMore." });
    expect(said).toEqual(["First point."]);
  });
});

describe("what the owner's words mean", () => {
  it("tells real words from noises", () => {
    expect(["uh-huh", "Mm-hm.", "um...", ""].map(hasRealWords)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(["yes", "no", "um, wait"].map(hasRealWords)).toEqual([true, true, true]);
  });

  it("knows the bot's own voice coming back through the microphone", () => {
    const said = ["Your meeting with Sam starts at noon.", "It clears up before noon."];
    expect(withoutEcho("Meeting with Sam starts at new.", said)).toBe("");
    expect(withoutEcho("Move the meeting to Friday please.", said)).toBe(
      "Move the meeting to Friday please.",
    );
    expect(withoutEcho("Noon.", said)).toBe("Noon.");
    expect(isSurelyOwner("Meeting with", said)).toBe(false);
    expect(isSurelyOwner("Move the", said)).toBe(true);
  });

  it("knows the bot's voice even when the recognizer misheard it", () => {
    const said = [
      "Hi, it's Atlas. How can I help?",
      "Should I go ahead?",
      "It clears up before noon.",
    ];
    expect(withoutEcho("Hyatt's Atlas", said)).toBe("");
    expect(withoutEcho("It clears up before New York", said)).toBe("");
    expect(withoutEcho("Yes, go ahead.", said)).toBe("Yes, go ahead.");
    expect(withoutEcho("Before noon.", said)).toBe("");
    expect(isOnlyEcho("How can I help", said)).toBe(true);
    expect(isOnlyEcho("How can I help. What is the weather", said)).toBe(false);
    expect(withoutEcho("noon.", said)).toBe("noon.");
    expect(withoutEcho("noon.", said, true)).toBe("");
  });

  it("keeps the owner's sentence when the bot's voice is in the same transcript", () => {
    const said = ["Take a hat and plenty of water with you.", "It clears up before noon."];
    const mixed = "Take a hat and plenty of water with it. And what about tomorrow morning?";
    expect(withoutEcho(mixed, said)).toBe("And what about tomorrow morning?");
    expect(isSurelyOwner(mixed, said)).toBe(true);
    expect(withoutEcho("It clears up before noon. Hold on.", said)).toBe("Hold on.");
  });

  it("separates stop talking from cancel the work", () => {
    expect(["Hold on.", "okay stop", "be quiet please"].map(isHushCommand)).toEqual([
      true,
      true,
      true,
    ]);
    expect(isHushCommand("cancel that")).toBe(false);
    expect(isHushCommand("hold on to the tickets")).toBe(false);
    expect(["Cancel that.", "never mind", "please stop"].map(isCancelCommand)).toEqual([
      true,
      true,
      true,
    ]);
    expect(isCancelCommand("cancel my dentist appointment")).toBe(false);
  });
});

describe("the call audio resampler", () => {
  const tone = (hz: number, rate: number, seconds: number) => {
    const pcm = Buffer.alloc(Math.round(rate * seconds) * 2);
    for (let i = 0; i < pcm.length / 2; i++) {
      pcm.writeInt16LE(Math.round(10_000 * Math.sin((2 * Math.PI * hz * i) / rate)), i * 2);
    }
    return pcm;
  };
  const loudness = (pcm: Buffer) => {
    let sum = 0;
    const from = 200;
    for (let i = from; i < pcm.length / 2; i++) sum += pcm.readInt16LE(i * 2) ** 2;
    return Math.sqrt(sum / (pcm.length / 2 - from));
  };

  it("gives the same samples whatever the chunk sizes", () => {
    const input = tone(440, 44_100, 0.5);
    const whole = createPcmResampler(44_100, 24_000).push(input);
    const chunked = createPcmResampler(44_100, 24_000);
    const parts: Buffer[] = [];
    for (let at = 0; at < input.length; at += 1_234) {
      parts.push(chunked.push(input.subarray(at, at + 1_234)));
    }
    expect(Buffer.concat(parts).equals(whole)).toBe(true);
    expect(whole.length / 2).toBeGreaterThan(11_980);
    expect(whole.length / 2).toBeLessThanOrEqual(12_000);
  });

  it("keeps speech loud and removes tones the lower rate cannot carry", () => {
    const speech = createPcmResampler(24_000, 16_000).push(tone(1_000, 24_000, 0.5));
    expect(loudness(speech)).toBeGreaterThan(6_900);
    expect(loudness(speech)).toBeLessThan(7_200);
    const tooHigh = createPcmResampler(24_000, 16_000).push(tone(10_500, 24_000, 0.5));
    expect(loudness(tooHigh)).toBeLessThan(70);
  });
});
