import { eq } from "drizzle-orm";
import { parseJson } from "@tiny-agents/std";
import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { policyDigest } from "../../crypto/secret-box";
import { vaultItems, type AppDatabase, type VaultItem } from "../../db";

export function storedList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    return parseJson("A vault item's list", raw, z.array(z.unknown())).filter(
      (v): v is string => typeof v === "string",
    );
  } catch {
    return [];
  }
}

function json(raw: string | null | undefined): unknown {
  if (!raw) return undefined;
  try {
    return parseJson("A vault item's header rule", raw, z.unknown());
  } catch {
    return undefined;
  }
}

export type PolicyColumns = Pick<
  VaultItem,
  "audience" | "originsJson" | "hostsJson" | "injectJson"
>;

export function vaultPolicyDigest(row: PolicyColumns): string {
  return policyDigest({
    audience: row.audience,
    origins: [...storedList(row.originsJson)].sort(),
    hosts: storedList(row.hostsJson)
      .map((h) => h.toLowerCase())
      .sort(),
    inject: json(row.injectJson) ?? null,
  });
}

export function freeHandle(
  reader: Pick<AppDatabase, "select">,
  base: string,
  most: number,
): string {
  for (let n = 1; n <= most; n++) {
    const handle = n === 1 ? base : `${base}-${n}`;
    const taken = reader
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(eq(vaultItems.handle, handle))
      .get();
    if (!taken) return handle;
  }
  throw Boom.conflict("No free handle for the saved item");
}
