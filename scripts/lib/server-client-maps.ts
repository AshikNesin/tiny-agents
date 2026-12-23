import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

interface BuiltFile {
  type: "asset" | "chunk";
  fileName: string;
  source?: string | Uint8Array;
}

export function withoutSources(map: string): string {
  const { version, sources, names, mappings } = JSON.parse(map) as Record<string, unknown>;
  return JSON.stringify({ version, sources, names, mappings });
}

export function serverClientMaps(dir: string) {
  return {
    name: "server-client-maps",
    apply: "build" as const,
    generateBundle(_options: unknown, bundle: Record<string, BuiltFile>) {
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      for (const file of Object.values(bundle)) {
        if (file.type !== "asset" || !file.fileName.endsWith(".js.map") || !file.source) continue;
        const map =
          typeof file.source === "string" ? file.source : new TextDecoder().decode(file.source);
        writeFileSync(path.join(dir, path.basename(file.fileName)), withoutSources(map));
      }
    },
  };
}
