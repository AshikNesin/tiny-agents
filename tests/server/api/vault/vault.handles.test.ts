import { asc } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { db, vaultItems, vaultValues } from "../../../../apps/web/src/server/db";
import { saveOwnedItem } from "../../../../apps/web/src/server/api/vault/vault.owned";
import { freeHandle } from "../../../../apps/web/src/server/api/vault/vault.policy";

async function take(handle: string): Promise<void> {
  await db
    .insert(vaultItems)
    .values({ handle, kind: "login", backend: "local", externalId: handle, label: handle });
}

describe("a free vault handle", () => {
  beforeEach(async () => {
    await db.delete(vaultItems);
    await db.delete(vaultValues);
  });

  it("is the base, then the base with the first free number from 2", async () => {
    expect(freeHandle(db, "github-com", 99)).toBe("github-com");
    await take("github-com");
    expect(freeHandle(db, "github-com", 99)).toBe("github-com-2");
    await take("github-com-2");
    await take("github-com-4");
    expect(freeHandle(db, "github-com", 99)).toBe("github-com-3");
    expect(freeHandle(db, "card-github-com", 99)).toBe("card-github-com");
  });

  it("refuses with a conflict once it has tried as many handles as it may", async () => {
    await take("github-com");
    await take("github-com-2");
    expect(() => freeHandle(db, "github-com", 2)).toThrow(
      expect.objectContaining({ statusCode: 409, message: "No free handle for the saved item" }),
    );
    expect(freeHandle(db, "github-com", 3)).toBe("github-com-3");
  });

  it("names each MCP connection's item mcp-<slug>, numbered when the slug repeats", async () => {
    const item = { owner: "Linear", slug: "linear", host: "mcp.linear.app", itemId: null };
    db.transaction((tx) => {
      saveOwnedItem(tx, { ...item, value: "first", via: "connections" });
      saveOwnedItem(tx, { ...item, value: "second", via: "connections" });
      saveOwnedItem(tx, { ...item, value: "third", via: "vault_import" });
    });
    const rows = await db
      .select({ handle: vaultItems.handle })
      .from(vaultItems)
      .orderBy(asc(vaultItems.handle));
    expect(rows.map((row) => row.handle)).toEqual(["mcp-linear", "mcp-linear-2", "mcp-linear-3"]);
  });
});
