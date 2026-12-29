import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { errorText, parseJson } from "@tiny-agents/std";
import type { PinnedFetch } from "@tiny-agents/agent/node";
import { Boom, HttpError } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { app } from "../../../../server/app-root";
import { db, kv, vaultItems } from "../../../../server/db";
import { guardedFetch } from "../../../../server/api/models/models.fetch";
import {
  createAppCredential,
  deleteItemRow,
} from "../../../../server/api/vault/vault.admin.service";
import {
  forgetAppCredential,
  resolveProviderSecret,
} from "../../../../server/api/vault/vault.service";

const DEEPGRAM_KEY_REF = "CALLS:deepgram-key";
const DEEPGRAM_HOST = "api.deepgram.com";
const DEEPGRAM_AUTH_URL = `https://${DEEPGRAM_HOST}/v1/auth/token`;

const deepgramKeyRefSchema = z.object({ handle: z.string().min(1), hint: z.string().min(1) });

const keyRefRow = () =>
  db.select({ value: kv.value }).from(kv).where(eq(kv.key, DEEPGRAM_KEY_REF)).get();

export interface DeepgramKeyRef {
  handle: string;
  hint: string;
}

export function readDeepgramKeyRef(): DeepgramKeyRef | null {
  const row = keyRefRow();
  if (!row) return null;
  try {
    return parseJson("Deepgram key reference", row.value, deepgramKeyRefSchema);
  } catch {
    return null;
  }
}

function keyHint(key: string): string {
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

async function verifyDeepgramKey(apiKey: string, send?: PinnedFetch): Promise<void> {
  let response: Response;
  try {
    response = await guardedFetch(
      DEEPGRAM_AUTH_URL,
      { method: "GET", headers: { Authorization: `Token ${apiKey}` } },
      { allowPrivateNetwork: false, ...(send ? { send } : {}) },
    );
  } catch (error) {
    throw new HttpError(
      502,
      `Could not reach Deepgram to check the key: ${errorText(error).slice(0, 160)}`,
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw Boom.badRequest("Deepgram rejected that API key.");
  }
  if (!response.ok) {
    throw new HttpError(502, `Deepgram could not check the key (HTTP ${response.status}).`);
  }
}

const VERIFIER_KEY = "calls.deepgramKeyVerifier";

export function setDeepgramKeyVerifierForTests(
  verifier: ((apiKey: string) => Promise<void>) | null,
): void {
  if (verifier) app().pluginState.set(VERIFIER_KEY, verifier);
  else app().pluginState.delete(VERIFIER_KEY);
}

function deepgramKeyVerifier(): (apiKey: string) => Promise<void> {
  return (
    (app().pluginState.get(VERIFIER_KEY) as ((apiKey: string) => Promise<void>) | undefined) ??
    verifyDeepgramKey
  );
}

export async function saveDeepgramKey(apiKey: string): Promise<DeepgramKeyRef> {
  const key = apiKey.trim();
  if (key.length < 10 || key.length > 200) {
    throw Boom.badRequest("Enter a Deepgram API key.");
  }
  await deepgramKeyVerifier()(key);
  const previous = readDeepgramKeyRef();
  const handle = `calls-deepgram-${randomBytes(4).toString("hex")}`;
  const row = await createAppCredential({
    handle,
    label: "Voice calls: Deepgram",
    value: key,
    hosts: [DEEPGRAM_HOST],
    inject: { as: "header", name: "Authorization", format: "Token {value}" },
  });
  if (previous) {
    forgetAppCredential(previous.handle);
    const old = db.select().from(vaultItems).where(eq(vaultItems.handle, previous.handle)).get();
    if (old) await deleteItemRow(old, { purge: true });
  }
  const ref = { handle: row.handle, hint: keyHint(key) };
  db.insert(kv)
    .values({ key: DEEPGRAM_KEY_REF, value: JSON.stringify(ref), expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value: JSON.stringify(ref), expiresAt: null } })
    .run();
  return ref;
}

export async function deleteDeepgramKey(): Promise<void> {
  const previous = readDeepgramKeyRef();
  db.delete(kv).where(eq(kv.key, DEEPGRAM_KEY_REF)).run();
  if (!previous) return;
  forgetAppCredential(previous.handle);
  const old = db.select().from(vaultItems).where(eq(vaultItems.handle, previous.handle)).get();
  if (old) await deleteItemRow(old, { purge: true });
}

export async function resolveDeepgramCallKey(
  resolve: (handle: string) => Promise<string> = (handle) =>
    resolveProviderSecret(handle, { providerName: "Deepgram voice calls", host: DEEPGRAM_HOST }),
): Promise<string | undefined> {
  const ref = readDeepgramKeyRef();
  if (!ref) return undefined;
  try {
    return await resolve(ref.handle);
  } catch (error) {
    logger.warn({ error }, "Calls: Deepgram key unavailable");
    return undefined;
  }
}
