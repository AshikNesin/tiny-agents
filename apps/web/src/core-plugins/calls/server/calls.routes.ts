import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { requireUser } from "@groot/core/utils/controller.utils";
import { parseJson, schemaFor } from "@tiny-agents/std";
import { reply, routes } from "../../../server/api/routes";
import { openSse } from "../../../server/api/streams/streams.sse";
import {
  callEndpoints as E,
  PI_SPEECH_VOICES,
  SPEECH_SPEEDS,
  callStreams as S,
  type HangUpCallBody,
  type RedialCallBody,
  type SaveDeepgramKeyBody,
  type SavePiSpeechServerBody,
  type StartCallBody,
  type VoiceCallSettingsData,
  type VoiceSampleBody,
} from "../contract";
import { getCallController, peekCallController } from "./calls.instance";
import {
  callsEnabled,
  deleteDeepgramKey,
  eligibleOpenAiAccounts,
  readCallSettings,
  readDeepgramKeyRef,
  saveCallSettings,
  saveDeepgramKey,
  saveVoiceCallSettingsSchema,
  spentTodayUsd,
} from "./calls.settings";
import {
  deletePiSpeechServer,
  readPiSpeechServerRef,
  savePiSpeechServer,
  speakSample,
} from "./pi-speech-server";

const startCallBodySchema = schemaFor<StartCallBody>()(
  z.object({
    botId: z.string().min(1),
    offer: z.string().min(1).optional(),
    replaceCurrent: z.boolean().optional(),
  }),
);

const redialCallBodySchema = schemaFor<RedialCallBody>()(
  z.object({
    callId: z.string().min(1),
    offer: z.string().min(1).optional(),
    reason: z.literal("wake").optional(),
  }),
);

const saveDeepgramKeyBodySchema = schemaFor<SaveDeepgramKeyBody>()(
  z.object({
    apiKey: z.string().min(10).max(200),
  }),
);

const savePiSpeechServerBodySchema = schemaFor<SavePiSpeechServerBody>()(
  z.object({
    url: z.string().trim().min(1).max(500),
    token: z.string().trim().min(1).max(500),
  }),
);

const voiceSampleBodySchema = schemaFor<VoiceSampleBody>()(
  z.object({
    voice: z.enum(PI_SPEECH_VOICES),
    speechSpeed: z.literal(SPEECH_SPEEDS),
  }),
);

const hangUpBodySchema = schemaFor<HangUpCallBody>()(
  z.object({
    callId: z.string().min(1).optional(),
    reason: z.literal("owner_hangup").optional(),
  }),
);

function requireOwner(c: Parameters<typeof requireUser>[0]): number {
  const viewer = c.get("viewer");
  if (viewer && viewer.kind !== "owner") {
    throw Boom.forbidden("Only the owner can use voice calls.");
  }
  return requireUser(c).userId;
}

function settingsData(): VoiceCallSettingsData {
  const controller = peekCallController();
  return {
    settings: readCallSettings(),
    accounts: eligibleOpenAiAccounts(),
    deepgramKeyHint: readDeepgramKeyRef()?.hint ?? null,
    piSpeechUrl: readPiSpeechServerRef()?.url ?? null,
    spentTodayUsd: controller ? controller.spentTodayUsd() : spentTodayUsd(),
    activeCall: controller ? controller.activeSummary() : null,
  };
}

const router = routes();

router.on(E.settings, (c) => {
  requireOwner(c);
  return reply(c, settingsData());
});

router.on(E.saveSettings, "signedIn", async (c) => {
  requireOwner(c);
  const parsed = saveVoiceCallSettingsSchema.safeParse(await c.req.json());
  if (!parsed.success) throw Boom.badRequest("Invalid voice call settings.");
  saveCallSettings(parsed.data);
  if (!parsed.data.enabled) {
    await peekCallController()?.hangUp("feature_disabled");
  }
  return reply(c, settingsData());
});

router.on(E.saveDeepgramKey, "signedIn", async (c) => {
  requireOwner(c);
  const parsed = saveDeepgramKeyBodySchema.safeParse(await c.req.json());
  if (!parsed.success) throw Boom.badRequest("Enter a Deepgram API key.");
  await saveDeepgramKey(parsed.data.apiKey);
  return reply(c, settingsData());
});

router.on(E.deleteDeepgramKey, "signedIn", async (c) => {
  requireOwner(c);
  await deleteDeepgramKey();
  return reply(c, settingsData());
});

router.on(E.savePiSpeechServer, "signedIn", async (c) => {
  requireOwner(c);
  const parsed = savePiSpeechServerBodySchema.safeParse(await c.req.json());
  if (!parsed.success) throw Boom.badRequest("Enter the server address and its token.");
  await savePiSpeechServer(parsed.data);
  return reply(c, settingsData());
});

router.on(E.deletePiSpeechServer, "signedIn", async (c) => {
  requireOwner(c);
  await deletePiSpeechServer();
  return reply(c, settingsData());
});

router.on(E.piSpeechSample, "signedIn", async (c) => {
  requireOwner(c);
  const parsed = voiceSampleBodySchema.safeParse(await c.req.json());
  if (!parsed.success) throw Boom.badRequest("Choose one of the pi-speech voices and speeds.");
  const wav = await speakSample(parsed.data);
  return reply(c, { wavBase64: wav.toString("base64") });
});

router.on(E.start, "signedIn", async (c) => {
  const userId = requireOwner(c);
  if (!callsEnabled()) {
    throw Boom.conflict("Turn on Voice calls in Settings → Features.", undefined, "FEATURE_OFF");
  }
  const parsed = startCallBodySchema.safeParse(await c.req.json());
  if (!parsed.success) throw Boom.badRequest("Invalid call request.");
  const result = await getCallController().startCall({
    botId: parsed.data.botId,
    offer: parsed.data.offer,
    userId,
    replaceCurrent: parsed.data.replaceCurrent,
  });
  return reply(c, result, 201);
});

router.on(E.redial, "signedIn", async (c) => {
  const userId = requireOwner(c);
  if (!callsEnabled()) {
    throw Boom.conflict("Turn on Voice calls in Settings → Features.", undefined, "FEATURE_OFF");
  }
  const parsed = redialCallBodySchema.safeParse(await c.req.json());
  if (!parsed.success) throw Boom.badRequest("Invalid redial request.");
  const result = await getCallController().redialCall({
    callId: parsed.data.callId,
    offer: parsed.data.offer,
    userId,
    ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
  });
  return reply(c, result);
});

router.on(E.hangUp, "signedIn", async (c) => {
  requireOwner(c);
  const raw = (await c.req.text()).trim();
  let body: HangUpCallBody = {};
  if (raw) {
    try {
      body = parseJson("Hang-up request", raw, hangUpBodySchema);
    } catch {
      throw Boom.badRequest("Invalid hang-up request.");
    }
  }
  const controller = peekCallController();
  const callId = controller
    ? await controller.hangUp(body.reason ?? "owner_hangup", body.callId)
    : null;
  return reply(c, { ended: callId !== null, callId });
});

router.on(S.state, (c) => {
  requireOwner(c);
  if (!callsEnabled()) {
    throw Boom.conflict("Turn on Voice calls in Settings → Features.", undefined, "FEATURE_OFF");
  }
  return openSse(c, (sse) => {
    const unsubscribe = getCallController().subscribe((event) => sse.write(event));
    sse.onClose(unsubscribe);
  });
});

export default router.hono;
