import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { like } from "drizzle-orm";
import { db, guests, kv, providers, vaultItems } from "../../../apps/web/src/server/db";
import type { VoiceCallSettingsData } from "../../../apps/web/src/core-plugins/calls/contract";
import { api, createTestApp } from "../helpers";
import { authToken } from "../fixtures";

const app = createTestApp();
let ownerToken: string;
let guestToken: string;

beforeAll(async () => {
  ownerToken = await authToken("calls-routes-owner@example.com", 1);
  guestToken = await authToken("calls-routes-guest@example.com", 2);
  db.insert(guests).values({ userId: 2 }).onConflictDoNothing().run();
});

afterEach(() => {
  db.delete(providers).run();
  db.delete(vaultItems).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

describe("voice calls routes", () => {
  it("refuses guests on settings, start, hang-up, and stream", async () => {
    expect((await api(app, "/api/v1/calls/settings", { token: guestToken })).status).toBe(403);
    expect(
      (
        await api(app, "/api/v1/calls/start", {
          method: "POST",
          token: guestToken,
          json: { botId: "b1", offer: "v=0" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await api(app, "/api/v1/calls/hang-up", {
          method: "POST",
          token: guestToken,
          json: {},
        })
      ).status,
    ).toBe(403);
    expect((await api(app, "/api/v1/calls/stream", { token: guestToken })).status).toBe(403);
    expect(
      (
        await api(app, "/api/v1/calls/redial", {
          method: "POST",
          token: guestToken,
          json: { callId: "c1", offer: "v=0" },
        })
      ).status,
    ).toBe(403);
  });

  it("lists only enabled OpenAI accounts on api.openai.com with a saved key and saves settings", async () => {
    const keyItem = db
      .insert(vaultItems)
      .values({
        handle: "openai-calls-route-key",
        kind: "api_key",
        backend: "local",
        externalId: "ext-route",
        label: "OpenAI Route Key",
      })
      .returning({ id: vaultItems.id })
      .get();

    const eligible = db
      .insert(providers)
      .values({
        name: "OpenAI Direct",
        kind: "openai",
        baseUrl: "https://api.openai.com/v1",
        credentialItemId: keyItem.id,
        enabled: true,
        status: "ok",
      })
      .returning({ id: providers.id })
      .get();

    db.insert(providers)
      .values({
        name: "OpenAI Custom Proxy",
        kind: "openai",
        baseUrl: "https://proxy.example.com/v1",
        credentialItemId: keyItem.id,
        enabled: true,
        status: "ok",
      })
      .run();

    db.insert(providers)
      .values({
        name: "OpenAI Without Key",
        kind: "openai",
        baseUrl: "https://api.openai.com/v1",
        credentialItemId: null,
        enabled: true,
        status: "unchecked",
      })
      .run();

    const initial = await api<VoiceCallSettingsData>(app, "/api/v1/calls/settings", {
      token: ownerToken,
    });
    expect(initial.status).toBe(200);
    expect(initial.body.data?.accounts).toEqual([
      { id: eligible.id, name: "OpenAI Direct", status: "ok" },
    ]);
    expect(initial.body.data?.settings).toEqual({
      enabled: false,
      providerId: null,
      voice: "marin",
      speechEagerness: "medium",
      dailyLimitUsd: 5,
      approveByVoice: true,
    });

    const saved = await api<VoiceCallSettingsData>(app, "/api/v1/calls/settings", {
      method: "PUT",
      token: ownerToken,
      json: {
        enabled: true,
        providerId: eligible.id,
        voice: "vesper",
        speechEagerness: "low",
        dailyLimitUsd: 12.5,
        approveByVoice: false,
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data?.settings).toEqual({
      enabled: true,
      providerId: eligible.id,
      voice: "vesper",
      speechEagerness: "low",
      dailyLimitUsd: 12.5,
      approveByVoice: false,
    });
  });

  it("refuses starting a call and opening the stream while voice calls are off", async () => {
    const startRes = await api(app, "/api/v1/calls/start", {
      method: "POST",
      token: ownerToken,
      json: { botId: "b1", offer: "v=0" },
    });
    expect(startRes.status).toBe(409);
    expect(JSON.stringify(startRes.body)).toContain("FEATURE_OFF");

    const streamRes = await api(app, "/api/v1/calls/stream", { token: ownerToken });
    expect(streamRes.status).toBe(409);
    expect(JSON.stringify(streamRes.body)).toContain("FEATURE_OFF");

    const redialRes = await api(app, "/api/v1/calls/redial", {
      method: "POST",
      token: ownerToken,
      json: { callId: "c1", offer: "v=0" },
    });
    expect(redialRes.status).toBe(409);
    expect(JSON.stringify(redialRes.body)).toContain("FEATURE_OFF");
  });
});
