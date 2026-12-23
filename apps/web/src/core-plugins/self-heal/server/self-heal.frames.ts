import { existsSync, readFileSync } from "node:fs";
import { SourceMap, type SourceMapPayload } from "node:module";
import path from "node:path";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";

const FRAME = /\bassets\/([\w-][\w.-]*\.js):(\d+):(\d+)/g;
const CHUNKS_MAX = 8;
const OWN_SOURCE = /\b((?:apps|packages)\/[\w./-]+\.tsx?):\d+:\d+/;

const clientMap = z.object({
  version: z.number(),
  sources: z.array(z.string()),
  names: z.array(z.string()),
  mappings: z.string(),
});

const mapsDir = () => path.resolve(process.cwd(), "dist/server/client-maps");

function readMap(dir: string, chunk: string): SourceMap | null {
  const file = path.join(dir, `${chunk}.map`);
  if (!existsSync(file)) return null;
  const map = parseJson(`The source map of ${chunk}`, readFileSync(file, "utf8"), clientMap);
  const payload: SourceMapPayload = { ...map, file: chunk, sourcesContent: [], sourceRoot: "" };
  return new SourceMap(payload);
}

export function sourceFrames(dir = mapsDir()): (stack: string) => string {
  const maps = new Map<string, SourceMap | null>();
  const mapOf = (chunk: string) => {
    if (!maps.has(chunk) && maps.size < CHUNKS_MAX) maps.set(chunk, readMap(dir, chunk));
    return maps.get(chunk) ?? null;
  };
  return (stack) =>
    stack.replace(FRAME, (frame, chunk: string, line: string, column: string) => {
      const entry = mapOf(chunk)?.findEntry(Number(line) - 1, Number(column) - 1);
      if (!entry || !("originalSource" in entry) || !entry.originalSource) return frame;
      const source = entry.originalSource
        .replace(/^(\.\.?\/)+/, "")
        .replace(/^.*node_modules\//, "node_modules/");
      return `${source}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
    });
}

export function ownSource(...stacks: string[]): string | undefined {
  for (const stack of stacks) {
    const source = OWN_SOURCE.exec(stack)?.[1];
    if (source) return source;
  }
  return undefined;
}
