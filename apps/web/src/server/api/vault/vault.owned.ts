import { eq } from "drizzle-orm";
import { vaultAuditEvents, vaultItems } from "../../db";
import type { DbTx } from "./backends/types";
import { deleteLocalItem, insertLocalItem, replaceLocalItem } from "./backends/local";
import { vaultPolicyDigest } from "./vault.policy";
import { vaultItemsChanged } from "./vault.admin.views";

export interface OwnedItem {
  owner: string;
  slug: string;
  host: string;
  value: string;
  itemId: string | null;
  via: "connections" | "vault_import";
}

function freeHandle(tx: DbTx, slug: string): string {
  for (let n = 1; ; n++) {
    const handle = n === 1 ? `mcp-${slug}` : `mcp-${slug}-${n}`;
    const taken = tx
      .select({ id: vaultItems.id })
      .from(vaultItems)
      .where(eq(vaultItems.handle, handle))
      .get();
    if (!taken) return handle;
  }
}

export function saveOwnedItem(tx: DbTx, input: OwnedItem): string {
  const policy = {
    audience: "bots",
    originsJson: "[]",
    hostsJson: JSON.stringify([input.host.toLowerCase()]),
    injectJson: null,
  };
  const digest = vaultPolicyDigest(policy);
  const label = `MCP connection: ${input.owner}`;
  const draft = {
    kind: "api_key" as const,
    title: label,
    urls: [],
    values: { value: input.value },
  };
  const found = input.itemId
    ? tx.select().from(vaultItems).where(eq(vaultItems.id, input.itemId)).get()
    : undefined;
  const existing = found?.backend === "local" ? found : undefined;
  let item: { id: string; handle: string };
  if (existing) {
    replaceLocalItem(tx, existing.externalId, { ...draft, title: existing.label }, digest);
    tx.update(vaultItems).set(policy).where(eq(vaultItems.id, existing.id)).run();
    item = existing;
  } else {
    item = tx
      .insert(vaultItems)
      .values({
        handle: freeHandle(tx, input.slug),
        kind: "api_key",
        backend: "local",
        externalId: insertLocalItem(tx, draft, digest),
        field: "value",
        label,
        ...policy,
        toolsJson: JSON.stringify(["mcp"]),
        botsJson: "[]",
      })
      .returning({ id: vaultItems.id, handle: vaultItems.handle })
      .get();
  }
  tx.insert(vaultAuditEvents)
    .values({
      itemId: item.id,
      handle: item.handle,
      tool: input.via,
      target: `mcp:${input.slug}`,
      outcome: existing ? "updated" : "created",
      reason: "values: value",
    })
    .run();
  vaultItemsChanged();
  return item.id;
}

export function deleteOwnedItem(tx: DbTx, itemId: string, slug: string): void {
  const item = tx.select().from(vaultItems).where(eq(vaultItems.id, itemId)).get();
  if (!item) return;
  if (item.backend === "local") deleteLocalItem(tx, item.externalId);
  tx.delete(vaultItems).where(eq(vaultItems.id, item.id)).run();
  tx.insert(vaultAuditEvents)
    .values({
      handle: item.handle,
      tool: "connections",
      target: `mcp:${slug}`,
      outcome: "deleted",
      reason: "the connection no longer uses it",
    })
    .run();
  vaultItemsChanged();
}
