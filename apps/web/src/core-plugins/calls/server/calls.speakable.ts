// Adapted from pi-roam-voice by Mario Zechner (https://github.com/badlogic/pi-roam-voice, MIT), voice/speech-text.ts.
const FENCE = /^\s*(?:```|~~~)/;
const RULE = /^\s*(?:[-*_=]\s*){3,}$/;
const TABLE_ROW = /^\s*\|/;
const BLOCK_MARK = /^\s*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/;
const SENTENCE_END = /[.!?…]+["'”’)\]]*(?=\s)/g;
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|approx|Mr|Mrs|Ms|Dr|No|cf|St)\.$/i;
const LIST_NUMBER = /(?:^|\n)\s*\d+[.)]$/;

function speakableLine(line: string): string {
  if (RULE.test(line) || TABLE_ROW.test(line)) return "";
  const block = BLOCK_MARK.test(line);
  const text = line
    .replace(/^\s*>\s?/, "")
    .replace(BLOCK_MARK, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<?https?:\/\/[^\s>)]+>?/g, "a link")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[\s("'])[*_]([^*_\s](?:[^*_]*[^*_\s])?)[*_](?=[\s).,!?:;"']|$)/g, "$1$2")
    .replace(/`+|\*\*|__|~~/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!/[\p{L}\p{N}\p{Sc}]/u.test(text)) return "";
  return block && !/[.!?…:;,]$/.test(text) ? `${text}.` : text;
}

export function hasUnspeakableBlock(markdown: string): boolean {
  return markdown.split(/\r?\n/).some((line) => FENCE.test(line) || TABLE_ROW.test(line));
}

export function speakableText(markdown: string): string {
  const spoken: string[] = [];
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const clean = speakableLine(line);
    if (clean) spoken.push(clean);
  }
  return spoken.join(" ");
}

export function sentencesReadyLength(text: string, from: number): number {
  let ready = from;
  SENTENCE_END.lastIndex = from;
  for (let match = SENTENCE_END.exec(text); match; match = SENTENCE_END.exec(text)) {
    const end = match.index + match[0].length;
    const before = text.slice(from, end);
    const insideCode = (before.match(/`/g)?.length ?? 0) % 2 === 1;
    if (insideCode || ABBREVIATION.test(before) || LIST_NUMBER.test(before)) continue;
    ready = end;
  }
  return ready;
}
