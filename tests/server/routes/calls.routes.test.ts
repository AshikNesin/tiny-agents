import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { HttpError } from "@groot/core/errors";
import { like } from "drizzle-orm";
import { db, guests, kv, providers, vaultItems } from "../../../apps/web/src/server/db";
import type { VoiceCallSettingsData } from "../../../apps/web/src/core-plugins/calls/contract";
import { setDeepgramKeyVerifierForTests } from "../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { api, createTestApp } from "../helpers";
import { authToken } from "../fixtures";
import { FAKE_TOKEN, FakePiSpeech } from "../api/calls/fake-pi-speech";

const app = createTestApp();
let ownerToken: string;
let guestToken: string;

beforeAll(async () => {
  ownerToken = await authToken("calls-routes-owner@example.com", 1);
  guestToken = await authToken("calls-routes-guest@example.com", 2);
  db.insert(guests).values({ userId: 2 }).onConflictDoNothing().run();
});

afterEach(() => {
  setDeepgramKeyVerifierForTests(null);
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
      provider: "openai",
      providerId: null,
      voice: "marin",
      speechEagerness: "medium",
      thinkModel: "open_ai/gpt-5.4-mini",
      speechSpeed: 1,
      dailyLimitUsd: 5,
      approveByVoice: true,
    });
    expect(initial.body.data?.deepgramKeyHint).toBeNull();

    const saved = await api<VoiceCallSettingsData>(app, "/api/v1/calls/settings", {
      method: "PUT",
      token: ownerToken,
      json: {
        enabled: true,
        provider: "openai",
        providerId: eligible.id,
        voice: "vesper",
        speechEagerness: "low",
        thinkModel: "open_ai/gpt-5.4-mini",
        speechSpeed: 1,
        dailyLimitUsd: 12.5,
        approveByVoice: false,
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data?.settings).toEqual({
      enabled: true,
      provider: "openai",
      providerId: eligible.id,
      voice: "vesper",
      speechEagerness: "low",
      thinkModel: "open_ai/gpt-5.4-mini",
      speechSpeed: 1,
      dailyLimitUsd: 12.5,
      approveByVoice: false,
    });

    const rejected = await api(app, "/api/v1/calls/settings", {
      method: "PUT",
      token: ownerToken,
      json: {
        enabled: true,
        provider: "deepgram",
        providerId: null,
        voice: "marin",
        speechEagerness: "low",
        thinkModel: "open_ai/gpt-5.4-mini",
        speechSpeed: 1,
        dailyLimitUsd: 12.5,
        approveByVoice: false,
      },
    });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).toContain("Deepgram voices");
  });

  it("saves, reports, and removes a Deepgram key for the owner only", async () => {
    const checked: string[] = [];
    setDeepgramKeyVerifierForTests(async (apiKey) => {
      checked.push(apiKey);
      if (!apiKey.startsWith("dg-")) {
        throw new HttpError(400, "Deepgram rejected that API key.");
      }
    });

    expect(
      (
        await api(app, "/api/v1/calls/deepgram-key", {
          method: "PUT",
          token: guestToken,
          json: { apiKey: "dg-guest-key-123456" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await api(app, "/api/v1/calls/deepgram-key", { method: "DELETE", token: guestToken }))
        .status,
    ).toBe(403);

    const refused = await api(app, "/api/v1/calls/deepgram-key", {
      method: "PUT",
      token: ownerToken,
      json: { apiKey: "not-deepgram-123456" },
    });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("Deepgram rejected that API key.");

    const saved = await api<VoiceCallSettingsData>(app, "/api/v1/calls/deepgram-key", {
      method: "PUT",
      token: ownerToken,
      json: { apiKey: "dg-route-key-2468" },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.data?.deepgramKeyHint).toBe("dg-r…2468");
    expect(JSON.stringify(saved.body)).not.toContain("dg-route-key-2468");
    expect(checked).toEqual(["not-deepgram-123456", "dg-route-key-2468"]);
    expect(db.select().from(vaultItems).all()).toHaveLength(1);

    const settings = await api<VoiceCallSettingsData>(app, "/api/v1/calls/settings", {
      token: ownerToken,
    });
    expect(settings.body.data?.deepgramKeyHint).toBe("dg-r…2468");

    const removed = await api<VoiceCallSettingsData>(app, "/api/v1/calls/deepgram-key", {
      method: "DELETE",
      token: ownerToken,
    });
    expect(removed.status).toBe(200);
    expect(removed.body.data?.deepgramKeyHint).toBeNull();
    expect(db.select().from(vaultItems).all()).toHaveLength(0);
  });

  it("saves, samples and removes a pi-speech server for the owner only", async () => {
    const speech = await new FakePiSpeech().listen();
    const sample = { voice: "supertonic-F3", speechSpeed: 1.35 };
    try {
      for (const [method, path, json] of [
        ["PUT", "pi-speech-server", { url: speech.url, token: FAKE_TOKEN }],
        ["DELETE", "pi-speech-server", undefined],
        ["POST", "pi-speech-sample", sample],
      ] as const) {
        const refused = await api(app, `/api/v1/calls/${path}`, {
          method,
          token: guestToken,
          json,
        });
        expect(refused.status).toBe(403);
      }

      const early = await api(app, "/api/v1/calls/pi-speech-sample", {
        method: "POST",
        token: ownerToken,
        json: sample,
      });
      expect(early.status).toBe(409);

      const saved = await api<VoiceCallSettingsData>(app, "/api/v1/calls/pi-speech-server", {
        method: "PUT",
        token: ownerToken,
        json: { url: speech.url, token: FAKE_TOKEN },
      });
      expect(saved.status).toBe(200);
      expect(saved.body.data?.piSpeechUrl).toBe(speech.url);
      expect(JSON.stringify(saved.body)).not.toContain(FAKE_TOKEN);

      const played = await api<{ wavBase64: string }>(app, "/api/v1/calls/pi-speech-sample", {
        method: "POST",
        token: ownerToken,
        json: sample,
      });
      expect(played.status).toBe(200);
      expect(Buffer.from(played.body.data!.wavBase64, "base64").toString()).toBe("RIFF-sample");
      expect(speech.samples).toEqual([
        {
          text: "Hi, this is how I will sound when you call me.",
          voice: "supertonic-F3",
          speed: 1.35,
        },
      ]);

      speech.ready = false;
      const unready = await api(app, "/api/v1/calls/pi-speech-sample", {
        method: "POST",
        token: ownerToken,
        json: sample,
      });
      expect(unready.status).toBe(424);
      expect(JSON.stringify(unready.body)).toContain("no speech models yet");

      const removed = await api<VoiceCallSettingsData>(app, "/api/v1/calls/pi-speech-server", {
        method: "DELETE",
        token: ownerToken,
      });
      expect(removed.body.data?.piSpeechUrl).toBeNull();
      expect(db.select().from(vaultItems).all()).toHaveLength(0);
    } finally {
      speech.close();
    }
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
