import { afterEach, describe, expect, it } from "vite-plus/test";
import type { Ears } from "../../../../apps/web/src/core-plugins/calls/server/providers/local.engine";
import { LocalListener } from "../../../../apps/web/src/core-plugins/calls/server/providers/local.listener";
import { until } from "../../fixtures/until";

const FRAME = 512;
const open: LocalListener[] = [];

afterEach(async () => {
  for (const listener of open.splice(0)) await listener.close();
});

function listen(options: { pauseMs?: number; read?: (pcm: Float32Array) => Promise<string> } = {}) {
  const log: string[] = [];
  const readings: number[] = [];
  const glimpses = { wanted: false, forget: false };
  const ears: Ears = {
    speechChances: async (pcm) =>
      Array.from({ length: pcm.length / FRAME }, (_, i) => pcm[i * FRAME]!),
    recognize: async (pcm) => {
      readings.push(pcm.length / FRAME);
      return options.read ? options.read(pcm) : `${pcm.length / FRAME} frames`;
    },
    close: () => log.push("closed"),
  };
  const listener = new LocalListener(ears, options.pauseMs ?? 500, {
    onStart: () => log.push("start"),
    wantsGlimpse: () => glimpses.wanted,
    onGlimpse: () => ({ forget: glimpses.forget }),
    onEnd: () => log.push("end"),
    onText: (text) => log.push(`text ${text}`),
    onError: (error) => log.push(`error ${String(error)}`),
  });
  open.push(listener);
  const hear = (frames: number, chance: number) =>
    listener.hear(new Float32Array(frames * FRAME).fill(chance));
  return { listener, log, readings, glimpses, hear };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("hearing where the owner's sentences begin and end", () => {
  it("ignores a click, then keeps the quiet lead-in and reads the words once the pause is over", async () => {
    const { log, readings, hear } = listen();
    hear(50, 0);
    hear(4, 0.9);
    hear(50, 0);
    await settle();
    expect(log).toEqual([]);

    hear(20, 0.9);
    hear(23, 0);
    await settle();
    expect(log).toEqual(["start"]);
    hear(1, 0);
    await until(() => log.length === 3, "the sentence is read");
    expect(log).toEqual(["start", "end", "text 46 frames"]);
    expect(readings).toEqual([46]);
  });

  it("does not end on a short breath, and reads again what followed it", async () => {
    const { log, readings, hear } = listen();
    hear(10, 0.9);
    hear(10, 0);
    hear(10, 0.9);
    hear(24, 0);
    await until(() => log.includes("end"), "the sentence ends");
    await settle();
    expect(readings).toEqual([16, 36]);
    expect(log).toEqual(["start", "end", "text 36 frames"]);
  });

  it("ends the sentence when the page stops sending sound", async () => {
    const { log, hear } = listen({ pauseMs: 20 });
    hear(10, 0.9);
    await until(() => log.includes("text 10 frames"), "the stalled sentence is read");
    expect(log).toEqual(["start", "end", "text 10 frames"]);
  });

  it("keeps sentences in order when a later one is read sooner, and reports a failed one", async () => {
    let finishFirst = (_text: string) => {};
    const answers = [
      new Promise<string>((resolve) => (finishFirst = resolve)),
      Promise.reject(new Error("no memory")),
      Promise.resolve("third"),
    ];
    answers[1]!.catch(() => {});
    const { log, hear } = listen({ read: () => answers.shift()! });
    for (let i = 0; i < 3; i++) {
      hear(10, 0.9);
      hear(24, 0);
    }
    await settle();
    expect(log.filter((entry) => entry.startsWith("text"))).toEqual([]);
    finishFirst("first");
    await until(() => log.includes("text third"), "all are read");
    expect(log.slice(-4)).toEqual(["text first", "error Error: no memory", "text ", "text third"]);
  });

  it("drops sound it knows is only the bot's voice, keeping the last moment of it", async () => {
    const { log, readings, glimpses, hear } = listen();
    glimpses.wanted = true;
    glimpses.forget = true;
    for (let i = 0; i < 100; i++) hear(1, 0.9);
    await settle();
    glimpses.wanted = false;
    hear(24, 0);
    await until(() => log.includes("end"), "the sentence ends");
    expect(readings.at(-1)).toBeLessThan(50);
    expect(readings.at(-1)).toBeGreaterThanOrEqual(31);
  });
});
