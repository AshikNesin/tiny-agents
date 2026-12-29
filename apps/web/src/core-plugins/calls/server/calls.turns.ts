// Adapted from pi-roam-voice by Mario Zechner (https://github.com/badlogic/pi-roam-voice, MIT), voice/interruption.ts.
const FILLER_WORDS: ReadonlySet<string> = new Set(
  "uh uhm um umm hm hmm mm mmm mhm mm-hm mm-hmm uh-huh ah oh eh er erm huh ha".split(" "),
);
const ECHO_MIN_WORDS = 3;
const ECHO_SHARE = 0.7;
const HUSH_PATTERN =
  /^(?:(?:ok|okay|please|hey|just|now) )*(?:stop|stop it|stop talking|be quiet|quiet|shut up|hold on|wait|hang on|enough|that's enough)(?: please| now)*$/;
const CANCEL_PATTERN =
  /^(?:(?:ok|okay|please|hey|just|now) )*(?:stop|stop it|stop that|cancel|cancel it|cancel that|abort|never mind|nevermind)(?: please| now)*$/;

function normalizeWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function spokenWords(text: string): string[] {
  return normalizeWords(text)
    .split(" ")
    .filter((word) => /[\p{L}\p{N}]/u.test(word) && !FILLER_WORDS.has(word));
}

function stem(word: string): string {
  return word.replace(/'s$/, "").replace(/(?<=\p{L}{3})s$/u, "");
}

export function hasRealWords(text: string): boolean {
  return spokenWords(text).some((word) => word.length > 1 || /\p{N}/u.test(word));
}

function echoShare(text: string, said: readonly string[]): number {
  const words = spokenWords(text).map(stem);
  if (words.length === 0) return 0;
  const known = new Set(said.flatMap(spokenWords).map(stem));
  return words.filter((word) => known.has(word)).length / words.length;
}

function isEcho(text: string, said: readonly string[]): boolean {
  return spokenWords(text).length >= ECHO_MIN_WORDS && echoShare(text, said) >= ECHO_SHARE;
}

function mayBecomeEcho(text: string, said: readonly string[]): boolean {
  if (isHushCommand(text)) return false;
  return spokenWords(text).length < ECHO_MIN_WORDS
    ? echoShare(text, said) === 1
    : isEcho(text, said);
}

const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?…])\s+/);

export function withoutEcho(text: string, said: readonly string[]): string {
  const sentences = sentencesOf(text);
  const drop = sentences.some((sentence) => isEcho(sentence, said)) ? mayBecomeEcho : isEcho;
  return sentences.filter((sentence) => !drop(sentence, said)).join(" ");
}

export function isSurelyOwner(text: string, said: readonly string[]): boolean {
  return sentencesOf(text).some(
    (sentence) => hasRealWords(sentence) && !mayBecomeEcho(sentence, said),
  );
}

export function isHushCommand(text: string): boolean {
  return HUSH_PATTERN.test(normalizeWords(text));
}

export function isCancelCommand(text: string): boolean {
  return CANCEL_PATTERN.test(normalizeWords(text));
}
