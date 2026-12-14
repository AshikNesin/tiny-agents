import type { ArtifactKind } from "@tiny-agents/agent";

export const PREVIEW_SOURCE_CHARS = 4_000;
const PREVIEW_LINES = 6;
const PREVIEW_CHARS = 280;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const codePoint = (value: number, fallback: string) =>
  Number.isInteger(value) && value > 0 && value <= 0x10ffff
    ? String.fromCodePoint(value)
    : fallback;

function htmlText(source: string): string {
  return source
    .replace(/<(script|style|head|template|noscript)\b[\s\S]*?(<\/\1>|$)/gi, " ")
    .replace(/<!--[\s\S]*?(-->|$)/g, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|header|footer|br)\s*>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>?/g, " ")
    .replace(/&(#\d+|[a-z]+);/gi, (whole, name: string) =>
      name.startsWith("#")
        ? codePoint(Number(name.slice(1)), whole)
        : (ENTITIES[name.toLowerCase()] ?? whole),
    );
}

function markdownLine(line: string): string {
  if (/^\s*```/.test(line) || /^\s*\|?\s*:?-{3,}/.test(line)) return "";
  return line
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\||\|$/g, "")
    .replace(/\s*\|\s*/g, " · ");
}

export function artifactPreview(kind: ArtifactKind, content: string): string | null {
  if (kind === "image" || kind === "file" || kind === "svg" || !content) return null;
  const text = kind === "html" ? htmlText(content) : content;
  const lines = text
    .split("\n")
    .map((line) =>
      kind === "code" || kind === "mermaid"
        ? line.trimEnd()
        : (kind === "markdown" ? markdownLine(line) : line).replace(/\s+/g, " ").trim(),
    )
    .filter((line) => line.trim() !== "")
    .slice(0, PREVIEW_LINES);
  const joined = lines.join("\n");
  if (!joined) return null;
  return joined.length > PREVIEW_CHARS
    ? `${joined.slice(0, PREVIEW_CHARS - 1).trimEnd()}…`
    : joined;
}
