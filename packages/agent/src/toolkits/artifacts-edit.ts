export interface ArtifactEdit {
  old_text: string;
  new_text: string;
  replace_all?: boolean;
}

interface EditFailure {
  index: number;
  message: string;
}

export interface EditOutcome {
  content: string;
  applied: number[];
  lines: number[];
  failures: EditFailure[];
}

const NEAREST_MAX_LINES = 12;

function occurrences(haystack: string, needle: string): number[] {
  const at: number[] = [];
  let from = 0;
  for (;;) {
    const found = haystack.indexOf(needle, from);
    if (found === -1) return at;
    at.push(found);
    from = found + needle.length;
  }
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length;

function lenientMatches(contentLines: string[], old: string): number[] {
  const want = old.replace(/\r\n/g, "\n").split("\n");
  if (want.at(-1) === "") want.pop();
  const norm = (line: string) => line.replace(/\s+$/, "");
  const target = want.map(norm);
  if (target.every((line) => line === "")) return [];
  const have = contentLines.map(norm);
  const hits: number[] = [];
  for (let i = 0; i + target.length <= have.length; i++) {
    if (target.every((line, k) => have[i + k] === line)) hits.push(i);
  }
  return hits;
}

function bigrams(text: string): Map<string, number> {
  const s = text.trim().toLowerCase();
  const grams = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    grams.set(g, (grams.get(g) ?? 0) + 1);
  }
  return grams;
}

function dice(a: Map<string, number>, b: Map<string, number>): number {
  let total = 0;
  let shared = 0;
  for (const n of a.values()) total += n;
  for (const n of b.values()) total += n;
  for (const [g, n] of a) shared += Math.min(n, b.get(g) ?? 0);
  return total === 0 ? 0 : (2 * shared) / total;
}

function nearestText(content: string, old: string): string {
  const lines = content.split("\n");
  const oldLines = old.split("\n");
  const probe = oldLines.find((line) => line.trim().length > 0);
  if (!probe) return "";
  const want = bigrams(probe);
  let best = -1;
  let bestScore = 0.3;
  for (let i = 0; i < lines.length; i++) {
    const score = dice(want, bigrams(lines[i]!));
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  if (best === -1) return "";
  const span = Math.min(Math.max(oldLines.length, 1) + 1, NEAREST_MAX_LINES);
  const end = Math.min(lines.length, best + span);
  return `Closest text is at lines ${best + 1}-${end}:\n${lines.slice(best, end).join("\n")}`;
}

function applyOne(
  content: string,
  edit: ArtifactEdit,
): { content: string; line: number } | { error: string } {
  if (edit.old_text.length === 0) return { error: "old_text is empty." };
  const exact = occurrences(content, edit.old_text);
  if (exact.length === 1 || (exact.length > 1 && edit.replace_all)) {
    const next = edit.replace_all
      ? content.split(edit.old_text).join(edit.new_text)
      : content.replace(edit.old_text, () => edit.new_text);
    return { content: next, line: lineAt(content, exact[0]!) };
  }
  if (exact.length > 1) {
    const where = exact.map((at) => lineAt(content, at)).join(", ");
    return {
      error: `old_text matches ${exact.length} places (lines ${where}). Add surrounding lines so it matches once, or set replace_all.`,
    };
  }
  const lines = content.split("\n");
  const loose = lenientMatches(lines, edit.old_text);
  if (loose.length === 1) {
    const start = loose[0]!;
    const count = edit.old_text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length;
    const replacement = edit.new_text.replace(/\n$/, "").split("\n");
    const next = [...lines.slice(0, start), ...replacement, ...lines.slice(start + count)];
    return { content: next.join("\n"), line: start + 1 };
  }
  const near = nearestText(content, edit.old_text);
  return {
    error: `old_text not found.${near ? ` ${near}` : " Read the artifact and copy it exactly."}`,
  };
}

export function applyEdits(content: string, edits: readonly ArtifactEdit[]): EditOutcome {
  let next = content;
  const applied: number[] = [];
  const lines: number[] = [];
  const failures: EditFailure[] = [];
  for (const [i, edit] of edits.entries()) {
    const result = applyOne(next, edit);
    if ("error" in result) {
      failures.push({ index: i + 1, message: result.error });
      continue;
    }
    next = result.content;
    applied.push(i + 1);
    lines.push(result.line);
  }
  return { content: next, applied, lines, failures };
}
