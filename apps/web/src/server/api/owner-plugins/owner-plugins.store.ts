import { eq, like } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import { db, kv } from "../../db";

const ROW_PREFIX = "OWNER_PLUGIN:";

export function approvedOwnerPlugins(): Record<string, string> {
  const rows = db
    .select({ key: kv.key, value: kv.value })
    .from(kv)
    .where(like(kv.key, `${ROW_PREFIX}%`))
    .all();
  return Object.fromEntries(
    rows.map((row) => [
      row.key.slice(ROW_PREFIX.length),
      parseJson(`owner plugin ${row.key}`, row.value, z.string()),
    ]),
  );
}

export function approveOwnerPlugin(id: string, hash: string): void {
  const value = JSON.stringify(hash);
  db.insert(kv)
    .values({ key: ROW_PREFIX + id, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
}

export function switchOffOwnerPlugin(id: string): void {
  db.delete(kv)
    .where(eq(kv.key, ROW_PREFIX + id))
    .run();
}
