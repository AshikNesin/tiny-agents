// Adapted from pi-roam-voice by Mario Zechner (https://github.com/badlogic/pi-roam-voice, MIT), voice/interruption.ts.
const FILLER_WORDS: ReadonlySet<string> = new Set(
  "uh uhm um umm hm hmm mm mmm mhm mm-hm mm-hmm uh-huh ah oh eh er erm huh ha".split(" "),
);
const ECHO_MIN_WORDS = 3;
const ECHO_SHARE = 0.7;
const MISHEARD_SHARE = 0.28;
const MISHEARD_MIN_LETTERS = 8;
const GLIMPSE_MIN_LETTERS = 5;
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

const lettersOf = (text: string) => normalizeWords(text).replace(/[^\p{L}\p{N}]/gu, "");

function closestEdits(part: string, whole: string): number {
  let row = Array.from({ length: whole.length + 1 }, () => 0);
  for (let i = 1; i <= part.length; i++) {
    const next = [i];
    for (let j = 1; j <= whole.length; j++) {
      const swap = row[j - 1]! + (part[i - 1] === whole[j - 1] ? 0 : 1);
      next.push(Math.min(swap, row[j]! + 1, next[j - 1]! + 1));
    }
    row = next;
  }
  return Math.min(...row);
}

function soundsLike(text: string, said: readonly string[], minLetters: number): boolean {
  const heard = lettersOf(text);
  if (heard.length < minLetters) return false;
  const limit = heard.length * MISHEARD_SHARE;
  return said.some((line) => closestEdits(heard, lettersOf(line)) <= limit);
}

function isEcho(text: string, said: readonly string[]): boolean {
  if (soundsLike(text, said, MISHEARD_MIN_LETTERS)) return true;
  return spokenWords(text).length >= ECHO_MIN_WORDS && echoShare(text, said) >= ECHO_SHARE;
}

function mayBecomeEcho(text: string, said: readonly string[]): boolean {
  if (isHushCommand(text)) return false;
  if (soundsLike(text, said, GLIMPSE_MIN_LETTERS)) return true;
  return spokenWords(text).length < ECHO_MIN_WORDS
    ? echoShare(text, said) === 1
    : isEcho(text, said);
}

const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?…])\s+/);

export function withoutEcho(text: string, said: readonly string[], echoCameBefore = false): string {
  const sentences = sentencesOf(text);
  const echoing = echoCameBefore || sentences.some((sentence) => isEcho(sentence, said));
  const drop = echoing ? mayBecomeEcho : isEcho;
  return sentences.filter((sentence) => !drop(sentence, said)).join(" ");
}

export function isOnlyEcho(text: string, said: readonly string[]): boolean {
  return sentencesOf(text).every((sentence) => isEcho(sentence, said));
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
