import { eq, like } from "drizzle-orm";
import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import type { OwnerPluginFile } from "../../../shared/api/owner-plugins";
import { db, kv } from "../../db";

const ROW_PREFIX = "OWNER_PLUGIN:";

export interface OwnerPluginApproval {
  hash: string;
  files: OwnerPluginFile[] | null;
}

const approvalSchema = z.union([
  z.string().transform((hash): OwnerPluginApproval => ({ hash, files: null })),
  z.object({
    hash: z.string(),
    files: z.array(z.object({ path: z.string(), text: z.string() })),
  }),
]);

export function approvedOwnerPlugins(): Record<string, OwnerPluginApproval> {
  const rows = db
    .select({ key: kv.key, value: kv.value })
    .from(kv)
    .where(like(kv.key, `${ROW_PREFIX}%`))
    .all();
  return Object.fromEntries(
    rows.map((row) => [
      row.key.slice(ROW_PREFIX.length),
      parseJson(`owner plugin ${row.key}`, row.value, approvalSchema),
    ]),
  );
}

export function approveOwnerPlugin(
  id: string,
  hash: string,
  files: readonly OwnerPluginFile[],
): void {
  const value = JSON.stringify({ hash, files });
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
