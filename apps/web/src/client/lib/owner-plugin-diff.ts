import { diffLines } from "diff";
import type { OwnerPluginFile } from "../../shared/api/owner-plugins";

export interface DiffLine {
  kind: "added" | "removed" | "same";
  text: string;
}

export interface FileChange {
  path: string;
  kind: "added" | "removed" | "changed";
  lines: DiffLine[];
}

const CONTEXT = 3;

function linesOf(before: string, after: string): DiffLine[] {
  return diffLines(before, after).flatMap((part) => {
    const kind = part.added ? "added" : part.removed ? "removed" : "same";
    const texts = part.value.split("\n");
    if (texts.at(-1) === "") texts.pop();
    return texts.map((text): DiffLine => ({ kind, text }));
  });
}

function nearAChange(lines: readonly DiffLine[]): DiffLine[] {
  const keep = lines.map((_, index) =>
    lines
      .slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1)
      .some((line) => line.kind !== "same"),
  );
  return lines.flatMap((line, index) => {
    if (keep[index]) return [line];
    return keep[index - 1] || index === 0 ? [{ kind: "same" as const, text: "…" }] : [];
  });
}

export function ownerPluginChanges(
  approved: readonly OwnerPluginFile[],
  files: readonly OwnerPluginFile[],
): FileChange[] {
  const before = new Map(approved.map((file) => [file.path, file.text]));
  const after = new Map(files.map((file) => [file.path, file.text]));
  const paths = [...new Set([...before.keys(), ...after.keys()])].toSorted();
  return paths.flatMap((path): FileChange[] => {
    const was = before.get(path);
    const now = after.get(path);
    if (was === now) return [];
    const kind = was === undefined ? "added" : now === undefined ? "removed" : "changed";
    return [{ path, kind, lines: nearAChange(linesOf(was ?? "", now ?? "")) }];
  });
}
