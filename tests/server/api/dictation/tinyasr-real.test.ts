import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  openRecognizer,
  speechLanguage,
  type Recognizer,
} from "../../../../apps/web/src/core-plugins/dictation/server/public";

const data = process.env.TINYASR_TEST_DATA;
const wav = process.env.TA_VERIFY_SPEECH_WAV;

function pcmOf(path: string): Float32Array {
  const bytes = readFileSync(path);
  const samples = bytes.subarray(bytes.indexOf("data") + 8);
  const pcm = new Float32Array(samples.length >> 1);
  for (let i = 0; i < pcm.length; i++) pcm[i] = samples.readInt16LE(i * 2) / 32_768;
  return pcm;
}

describe.skipIf(!data || !wav)("TinyASR on a recorded English sentence", () => {
  let recognizer: Recognizer;
  let pcm: Float32Array;

  beforeAll(async () => {
    vi.stubEnv("AGENT_DB_PATH", join(data!, "agent.db"));
    pcm = pcmOf(wav!);
    recognizer = await openRecognizer(speechLanguage("en")!, () => {});
  }, 300_000);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("reads the whole recording", async () => {
    expect(await recognizer.read(pcm)).toMatch(
      /^However, due to the slow communication channels.*lag behind/,
    );
  });

  it("streams it live, showing words before the end, and settles on the same sentence", async () => {
    const live = await recognizer.listen();
    const shown: string[] = [];
    for (let at = 0; at < pcm.length; at += 1_600) {
      const { committed, tentative } = await live.feed(pcm.slice(at, at + 1_600));
      shown.push(committed + tentative);
    }
    expect(shown.some((text) => text.startsWith("However"))).toBe(true);
    expect(await live.finish()).toMatch(
      /^However, due to the slow communication channels.*lag behind/,
    );
  });
});
