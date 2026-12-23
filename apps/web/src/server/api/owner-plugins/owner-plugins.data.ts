import { eq, like } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { db, kv } from "../../db";

const MAX_KEY_CHARS = 200;
const MAX_VALUE_BYTES = 100_000;
const MAX_KEYS = 1_000;

export interface OwnerPluginStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

const rowPrefixOf = (id: string) => `PLUGIN_DATA:${id}:`;

export function clearOwnerPluginStore(id: string): void {
  db.delete(kv)
    .where(like(kv.key, `${rowPrefixOf(id)}%`))
    .run();
}

export function ownerPluginStore(id: string): OwnerPluginStore {
  const rowPrefix = rowPrefixOf(id);
  const row = (key: string) => {
    if (typeof key !== "string" || key === "" || key.length > MAX_KEY_CHARS) {
      throw new Error(`A store key is 1 to ${MAX_KEY_CHARS} characters of text.`);
    }
    return rowPrefix + key;
  };
  const keys = () =>
    db
      .select({ key: kv.key })
      .from(kv)
      .where(like(kv.key, `${rowPrefix}%`))
      .all()
      .map((found) => found.key.slice(rowPrefix.length));
  return {
    async get(key) {
      const found = db
        .select({ value: kv.value })
        .from(kv)
        .where(eq(kv.key, row(key)))
        .get();
      return found ? parseJson(`plugin data ${id}/${key}`, found.value, z.unknown()) : undefined;
    },
    async set(key, value) {
      const text = JSON.stringify(value);
      if (text === undefined)
        throw new Error("A stored value must be JSON: text, numbers, lists and objects.");
      if (Buffer.byteLength(text) > MAX_VALUE_BYTES) {
        throw new Error(`A stored value is at most ${MAX_VALUE_BYTES} bytes of JSON.`);
      }
      const name = row(key);
      const known = keys();
      if (!known.includes(key) && known.length >= MAX_KEYS) {
        throw new Error(`A plugin stores at most ${MAX_KEYS} keys.`);
      }
      db.insert(kv)
        .values({ key: name, value: text, expiresAt: null })
        .onConflictDoUpdate({ target: kv.key, set: { value: text, expiresAt: null } })
        .run();
    },
    async delete(key) {
      db.delete(kv)
        .where(eq(kv.key, row(key)))
        .run();
    },
    async list(prefix = "") {
      return keys()
        .filter((key) => key.startsWith(prefix))
        .toSorted();
    },
  };
}
