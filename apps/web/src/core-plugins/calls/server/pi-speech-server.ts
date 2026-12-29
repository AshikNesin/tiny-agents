import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { errorText, parseJson } from "@tiny-agents/std";
import { isPrivateAddress } from "@tiny-agents/agent";
import { resolvePublic } from "@tiny-agents/agent/node";
import { Boom, HttpError } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { db, kv } from "../../../server/db";
import { checkBaseUrl, guardedFetch } from "../../../server/api/models/models.fetch";
import { createAppCredential } from "../../../server/api/vault/vault.admin.service";
import { resolveProviderSecret } from "../../../server/api/vault/vault.service";
import type { VoiceSampleBody } from "../contract";
import { dropCallCredential } from "./calls.settings";

const SERVER_KEY = "CALLS:pi-speech-server";
const CHECK_TIMEOUT_MS = 10_000;
const SAMPLE_TIMEOUT_MS = 60_000;
const SAMPLE_TEXT = "Hi, this is how I will sound when you call me.";

const serverRefSchema = z.object({ url: z.string().min(1), handle: z.string().min(1) });
const healthSchema = z.looseObject({
  server: z.literal("pi-speech"),
  api: z.number().int().min(1),
});

const modelsSchema = z.looseObject({ state: z.string() });

export type PiSpeechServerRef = z.infer<typeof serverRefSchema>;

export interface PiSpeechServer {
  readonly url: string;
  readonly token: string;
}

export function readPiSpeechServerRef(): PiSpeechServerRef | null {
  const row = db.select({ value: kv.value }).from(kv).where(eq(kv.key, SERVER_KEY)).get();
  if (!row) return null;
  try {
    return parseJson("pi-speech server", row.value, serverRefSchema);
  } catch {
    return null;
  }
}

async function checkedServerUrl(raw: string): Promise<string> {
  let url: string;
  try {
    url = checkBaseUrl(raw, true);
    const { addresses } = await resolvePublic(new URL(url), { allowPrivateNetwork: true });
    if (url.startsWith("http:") && !addresses.every(isPrivateAddress)) {
      throw new Error(
        "Use https for a server on the internet. Plain http would send your voice unencrypted.",
      );
    }
  } catch (error) {
    throw Boom.badRequest(errorText(error));
  }
  return url;
}

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await guardedFetch(
      url,
      { ...init, signal: AbortSignal.timeout(timeoutMs) },
      { allowPrivateNetwork: true },
    );
  } catch (error) {
    throw new HttpError(502, `Could not reach pi-speech: ${errorText(error).slice(0, 160)}`);
  }
}

async function verifyServer(url: string, token: string): Promise<void> {
  const health = await request(`${url}/health`, { method: "GET" }, CHECK_TIMEOUT_MS);
  try {
    parseJson("pi-speech health", await health.text(), healthSchema);
  } catch (error) {
    logger.debug({ error, status: health.status }, "Calls: not a pi-speech server");
    throw Boom.badRequest("No pi-speech server answered at that address.");
  }
  const voices = await request(
    `${url}/voices`,
    { method: "GET", headers: { Authorization: `Bearer ${token}` } },
    CHECK_TIMEOUT_MS,
  );
  await voices.body?.cancel();
  if (voices.status === 401) throw Boom.badRequest("pi-speech rejected that token.");
  if (!voices.ok) {
    throw new HttpError(502, `pi-speech could not check the token (HTTP ${voices.status}).`);
  }
}

export async function savePiSpeechServer(input: { url: string; token: string }): Promise<void> {
  const url = await checkedServerUrl(input.url);
  const token = input.token.trim();
  await verifyServer(url, token);
  const previous = readPiSpeechServerRef();
  const row = await createAppCredential({
    handle: `calls-pi-speech-${randomBytes(4).toString("hex")}`,
    label: "Voice calls: pi-speech",
    value: token,
    hosts: [new URL(url).hostname],
    inject: { as: "header", name: "Authorization", format: "Bearer {value}" },
  });
  const value = JSON.stringify({ url, handle: row.handle } satisfies PiSpeechServerRef);
  db.insert(kv)
    .values({ key: SERVER_KEY, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
  if (previous) await dropCallCredential(previous.handle);
}

export async function deletePiSpeechServer(): Promise<void> {
  const previous = readPiSpeechServerRef();
  db.delete(kv).where(eq(kv.key, SERVER_KEY)).run();
  if (previous) await dropCallCredential(previous.handle);
}

export async function resolvePiSpeechServer(): Promise<PiSpeechServer | undefined> {
  const ref = readPiSpeechServerRef();
  if (!ref) return undefined;
  try {
    const token = await resolveProviderSecret(ref.handle, {
      providerName: "pi-speech voice calls",
      host: new URL(ref.url).hostname,
    });
    return { url: ref.url, token };
  } catch (error) {
    logger.warn({ error }, "Calls: pi-speech token unavailable");
    return undefined;
  }
}

async function modelsReady({ url, token }: PiSpeechServer): Promise<boolean> {
  const response = await request(
    `${url}/models`,
    { method: "GET", headers: { Authorization: `Bearer ${token}` } },
    CHECK_TIMEOUT_MS,
  );
  return parseJson("pi-speech models", await response.text(), modelsSchema).state === "ready";
}

export async function speakSample(input: VoiceSampleBody): Promise<Buffer> {
  const server = await resolvePiSpeechServer();
  if (!server) throw Boom.conflict("Save your pi-speech server first.", undefined, "NO_ACCOUNT");
  const response = await request(
    `${server.url}/speak`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${server.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: SAMPLE_TEXT, voice: input.voice, speed: input.speechSpeed }),
    },
    SAMPLE_TIMEOUT_MS,
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new HttpError(
      502,
      (await modelsReady(server))
        ? `pi-speech could not speak the sample (HTTP ${response.status}).`
        : "pi-speech has no speech models yet. Start it with --download and try again.",
    );
  }
  return Buffer.from(await response.arrayBuffer());
}
