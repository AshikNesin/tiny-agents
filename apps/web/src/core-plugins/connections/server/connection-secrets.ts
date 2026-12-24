import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { connections, db, vaultItems } from "../../../server/db";
import {
  needsReseal,
  open,
  openJson,
  seal,
  sealJson,
  type SecretBinding,
} from "../../../server/crypto/secret-box";
import type { DbTx } from "../../../server/api/vault/backends/types";
import { saveOwnedItem, type OwnedItem } from "../../../server/api/vault/vault.owned";

const binding = (connectionId: string, field: "secret_enc" | "oauth_enc"): SecretBinding => ({
  purpose: "connection",
  record: connectionId,
  field,
});

export function sealHeaderSecret(connectionId: string, value: string): string {
  return seal(value, binding(connectionId, "secret_enc"));
}

export function openHeaderSecret(connectionId: string, stored: string): string {
  return open(stored, binding(connectionId, "secret_enc"));
}

export function sealOAuthState(connectionId: string, state: unknown): string {
  return sealJson(state, binding(connectionId, "oauth_enc"));
}

export function openOAuthState<S extends z.ZodType>(
  connectionId: string,
  stored: string | null | undefined,
  schema: S,
): z.infer<S> | undefined {
  return openJson(
    "A connection's sealed OAuth state",
    stored,
    binding(connectionId, "oauth_enc"),
    schema,
  );
}

export interface OwnSecretTarget {
  id: string;
  name: string;
  slug: string;
  url: string;
  secretItemId: string | null;
}

export function writeOwnHeaderSecret(
  tx: DbTx,
  connection: OwnSecretTarget,
  value: string,
  via: OwnedItem["via"],
): string {
  const itemId = saveOwnedItem(tx, {
    owner: connection.name,
    slug: connection.slug,
    host: new URL(connection.url).hostname,
    value,
    itemId: connection.secretItemId,
    via,
  });
  tx.update(connections)
    .set({ secretItemId: itemId, secretEnc: null })
    .where(eq(connections.id, connection.id))
    .run();
  return itemId;
}

export function ownHeaderHandle(itemId: string): string {
  const item = db
    .select({ handle: vaultItems.handle })
    .from(vaultItems)
    .where(eq(vaultItems.id, itemId))
    .get();
  if (!item) {
    throw new Error("This connection's header value was deleted from the vault. Enter it again.");
  }
  return item.handle;
}

export async function resealConnectionSecrets(): Promise<number> {
  const rows = await db
    .select({
      id: connections.id,
      secretEnc: connections.secretEnc,
      oauthEnc: connections.oauthEnc,
    })
    .from(connections);
  const writes = rows.flatMap((row) => [
    ...(row.secretEnc && needsReseal(row.secretEnc, "connection")
      ? [
          db
            .update(connections)
            .set({ secretEnc: sealHeaderSecret(row.id, openHeaderSecret(row.id, row.secretEnc)) })
            .where(and(eq(connections.id, row.id), eq(connections.secretEnc, row.secretEnc)))
            .returning({ id: connections.id }),
        ]
      : []),
    ...(row.oauthEnc && needsReseal(row.oauthEnc, "connection")
      ? [
          db
            .update(connections)
            .set({
              oauthEnc: sealOAuthState(row.id, openOAuthState(row.id, row.oauthEnc, z.unknown())),
            })
            .where(and(eq(connections.id, row.id), eq(connections.oauthEnc, row.oauthEnc)))
            .returning({ id: connections.id }),
        ]
      : []),
  ]);
  return (await Promise.all(writes)).reduce((sum, done) => sum + done.length, 0);
}
