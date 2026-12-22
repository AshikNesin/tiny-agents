import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseJson } from "@tiny-agents/std";
import { z } from "zod";

const saved = z.object({
  server: z.string(),
  client: z.looseObject({ client_id: z.string() }).optional(),
  tokens: z.looseObject({ access_token: z.string(), token_type: z.string() }).optional(),
});

export type SavedLogin = z.infer<typeof saved>;

export interface LoginStore {
  read(): Promise<SavedLogin | undefined>;
  write(login: SavedLogin): Promise<void>;
  clear(): Promise<void>;
}

function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export function createLoginStore(folder: string): LoginStore {
  const file = path.join(folder, "login.json");
  return {
    async read() {
      try {
        return parseJson(file, await readFile(file, "utf8"), saved);
      } catch (error) {
        if (missing(error)) return undefined;
        throw error;
      }
    },
    async write(login) {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const next = `${file}.${process.pid}`;
      await writeFile(next, JSON.stringify(login), { mode: 0o600 });
      await rename(next, file);
    },
    clear: () => rm(file, { force: true }),
  };
}
