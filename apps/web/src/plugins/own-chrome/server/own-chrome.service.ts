import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import type { ExtensionChrome } from "@tiny-agents/browser-sdk/extension";
import { removeLoginsOf } from "./logins";
import { app } from "../../../server/app-root";
import { db, ownChromes } from "../../../server/db";
import type { Jsonified } from "../../../shared/json";
import type { OwnChrome, PairBody, PairingCode } from "../contract";

const PAIRING_TTL_MS = 5 * 60_000;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export function startPairing(userId: number, now = Date.now()): PairingCode {
  const { pairing } = app().ownChrome;
  for (const [hash, offer] of pairing) if (offer.expiresAt <= now) pairing.delete(hash);
  const code = randomBytes(18).toString("base64url");
  const expiresAt = now + PAIRING_TTL_MS;
  pairing.set(sha256(code), { userId, expiresAt });
  return { code, expiresAt: new Date(expiresAt).toISOString() };
}

export async function pairChrome({ code, name }: PairBody, now = Date.now()): Promise<string> {
  const { pairing } = app().ownChrome;
  const hash = sha256(code);
  const offer = pairing.get(hash);
  pairing.delete(hash);
  if (!offer || offer.expiresAt <= now) {
    throw Boom.unauthorized("That pairing link was used or has expired. Make a new one.");
  }
  const key = randomBytes(32).toString("base64url");
  await db.insert(ownChromes).values({ userId: offer.userId, name, keyHash: sha256(key) });
  return key;
}

export async function chromeForKey(key: string): Promise<{ id: string; userId: number }> {
  const found = await db.query.ownChromes.findFirst({
    where: eq(ownChromes.keyHash, sha256(key)),
    columns: { id: true, userId: true },
  });
  if (!found) throw Boom.unauthorized("This Chrome is not paired any more. Pair it again.");
  return found;
}

export async function listOwnChromes(): Promise<Jsonified<OwnChrome>[]> {
  const rows = await db.select().from(ownChromes).orderBy(desc(ownChromes.createdAt));
  const connected = new Set(app().ownChrome.connected.map((one) => one.id));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    connected: connected.has(row.id),
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function removeOwnChrome(id: string): Promise<void> {
  await removeLoginsOf(id);
  const [removed] = await db
    .delete(ownChromes)
    .where(eq(ownChromes.id, id))
    .returning({ id: ownChromes.id });
  if (!removed) throw Boom.notFound("No such Chrome.");
  for (const one of app().ownChrome.connected) if (one.id === id) one.chrome.close();
}

export function chromeConnected(id: string, chrome: ExtensionChrome): void {
  const state = app().ownChrome;
  const entry = { id, chrome };
  for (const earlier of state.connected) if (earlier.id === id) earlier.chrome.close();
  state.connected.push(entry);
  const seen = () =>
    db.update(ownChromes).set({ lastSeenAt: new Date() }).where(eq(ownChromes.id, id)).run();
  seen();
  chrome.onClose(() => {
    state.connected.splice(state.connected.indexOf(entry), 1);
    seen();
  });
}

export function connectedChrome(): ExtensionChrome | undefined {
  return app().ownChrome.connected.at(-1)?.chrome;
}
