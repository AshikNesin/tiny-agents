import { z } from "zod";

const wordSchema = z.object({ text: z.string(), join: z.boolean().optional() });

const eventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("commit"), words: z.array(wordSchema) }),
  z.object({ type: z.literal("replace"), words: z.array(wordSchema) }),
  z.object({ type: z.literal("partial"), open: z.array(wordSchema), tail: z.array(wordSchema) }),
  z.object({ type: z.literal("eou"), at: z.number(), p: z.number() }),
]);

export const speechWordsSchema = z.array(wordSchema);
export const speechEventsSchema = z.array(eventSchema);

export type SpeechWord = z.infer<typeof wordSchema>;
export type SpeechEvent = z.infer<typeof eventSchema>;

export function wordsText(words: readonly SpeechWord[], before = ""): string {
  let text = "";
  for (const word of words) {
    const written = before + text;
    text += (written === "" || word.join || written.endsWith("\n") ? "" : " ") + word.text;
  }
  return text;
}

export class LiveTranscript {
  #committed: SpeechWord[] = [];
  #open: SpeechWord[] = [];

  apply(events: readonly SpeechEvent[]): { committed: string; tentative: string } {
    for (const event of events) {
      if (event.type === "commit") {
        this.#committed.push(...event.words);
        this.#open = [];
      } else if (event.type === "replace") {
        this.#committed = [...event.words];
        this.#open = [];
      } else if (event.type === "partial") {
        this.#open = [...event.open, ...event.tail];
      }
    }
    const committed = wordsText(this.#committed);
    return { committed, tentative: wordsText(this.#open, committed) };
  }

  get text(): string {
    return wordsText(this.#committed).trim();
  }
}
