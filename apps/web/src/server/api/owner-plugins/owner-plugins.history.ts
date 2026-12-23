import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import type { OwnerPluginFile } from "../../../shared/api/owner-plugins";
import { db, kv } from "../../db";

const ROW_PREFIX = "OWNER_PLUGIN_HISTORY:";
const MAX_OWNER_PLUGIN_VERSIONS = 10;

const versionsSchema = z.array(z.array(z.object({ path: z.string(), text: z.string() })));

export function earlierVersions(id: string): OwnerPluginFile[][] {
  const row = db
    .select({ value: kv.value })
    .from(kv)
    .where(eq(kv.key, ROW_PREFIX + id))
    .get();
  return row ? parseJson(`owner plugin history ${id}`, row.value, versionsSchema) : [];
}

function save(id: string, versions: readonly OwnerPluginFile[][]): void {
  if (versions.length === 0) {
    forgetVersions(id);
    return;
  }
  const value = JSON.stringify(versions);
  db.insert(kv)
    .values({ key: ROW_PREFIX + id, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
}

export function keepVersion(id: string, files: readonly OwnerPluginFile[]): void {
  save(id, [...earlierVersions(id), [...files]].slice(-MAX_OWNER_PLUGIN_VERSIONS));
}

export function dropLatestVersion(id: string): void {
  save(id, earlierVersions(id).slice(0, -1));
}

export function forgetVersions(id: string): void {
  db.delete(kv)
    .where(eq(kv.key, ROW_PREFIX + id))
    .run();
}
