import { randomUUID } from "node:crypto";
import { WebSocket, type RawData } from "ws";
import { z } from "zod";
import { errorText, parseJson } from "@tiny-agents/std";
import { secretRedactor } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import type { PinnedFetch } from "@tiny-agents/agent/node";
import { Boom } from "@groot/core/errors";
import { guardedFetch } from "../../../../server/api/models/models.fetch";
import { readCallSettings } from "../calls.settings";
import type { VoiceProvider } from "../voice-provider";
import { chosenOpenAiAccountId, resolveOpenAiCallKey } from "./openai.account";
import {
  VoiceLineError,
  type LineEvent,
  type OpenLine,
  type OpenVoiceLineInput,
  type PendingSpeech,
  type VoiceLine,
} from "../voice-line";

export const GPT_LIVE_MODEL = "gpt-live-1.2";
const STANDBY_IDLE_TIMEOUT_S = 20;
const SESSIONS_URL = "https://api.openai.com/v1/live/sessions";
const ATTACH_BASE = "wss://api.openai.com/v1/live/sessions";
const CLOSE_TIMEOUT_MS = 5_000;
const FINALIZE_TIMEOUT_MS = 3_000;

export interface LiveSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: "open", listener: () => void): void;
  on(event: "message", listener: (data: RawData) => void): void;
  on(event: "close", listener: (code: number, reason: Buffer) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
}

export interface GptLiveOptions {
  send?: PinnedFetch;
  createSocket?: (url: string, headers: Record<string, string>) => LiveSocket;
}

const createSessionResponseSchema = z.object({
  session: z.object({ id: z.string().min(1) }),
  transport: z.object({ sdp: z.string().min(1) }),
});

const openAiErrorSchema = z.object({
  error: z
    .object({
      message: z.string().optional(),
      code: z.string().nullable().optional(),
      type: z.string().optional(),
    })
    .optional(),
});

const serverEventSchema = z.looseObject({
  type: z.string(),
  event_id: z.string().optional(),
  client_event_id: z.string().optional(),
  delta: z.string().optional(),
  start_ms: z.number().optional(),
  end_ms: z.number().optional(),
  offset_ms: z.number().optional(),
  reason: z.string().optional(),
  delegation: z
    .object({
      id: z.string(),
      target: z.string().optional(),
    })
    .optional(),
  usage: z
    .object({
      seconds: z.number().optional(),
    })
    .optional(),
  error: z
    .object({
      message: z.string().optional(),
      code: z.string().nullable().optional(),
      client_event_id: z.string().optional(),
    })
    .optional(),
});

function sanitizeErrorText(raw: string, apiKey: string): string {
  const withoutKey = apiKey ? raw.split(apiKey).join("[redacted]") : raw;
  return secretRedactor.scrub(withoutKey).slice(0, 240);
}

function mapHttpError(status: number, body: string, apiKey: string): VoiceLineError {
  let code = "";
  let message = "";
  try {
    const parsed = parseJson("OpenAI live error", body, openAiErrorSchema);
    code = parsed.error?.code ?? parsed.error?.type ?? "";
    message = parsed.error?.message ?? "";
  } catch {
    message = body;
  }
  const combined = `${code} ${message}`.toLowerCase();
  if (status === 401 || status === 403) {
    return new VoiceLineError(
      "ACCOUNT_LOCKED",
      "OpenAI rejected the saved API key. Check your OpenAI account in Settings → Models.",
      409,
    );
  }
  if (
    status === 402 ||
    combined.includes("insufficient_quota") ||
    combined.includes("billing") ||
    combined.includes("quota")
  ) {
    return new VoiceLineError(
      "NO_CREDIT",
      "Your OpenAI account is out of credit. Add billing credit on OpenAI and try again.",
      402,
    );
  }
  if (status === 429) {
    return new VoiceLineError(
      "RATE_LIMITED",
      "OpenAI rate limited voice calls. Wait a moment and try again.",
      429,
    );
  }
  const detail = sanitizeErrorText(message || `HTTP ${status}`, apiKey);
  return new VoiceLineError("OPENAI_ERROR", `Could not start the voice line: ${detail}`, 502);
}

function isAudioMirrorFrame(raw: string): boolean {
  return (
    raw.includes('"session.input_audio.append"') || raw.includes('"session.output_audio.delta"')
  );
}

function rawToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data).toString("utf8");
}

type ParsedServerMessage =
  | { kind: "line"; event: LineEvent }
  | { kind: "commentaryAck"; clientEventId?: string }
  | { kind: "commentaryIncomplete"; clientEventId?: string; event: LineEvent };

function parseServerMessage(raw: string, apiKey: string): ParsedServerMessage | null {
  if (isAudioMirrorFrame(raw)) return null;
  let event: z.infer<typeof serverEventSchema>;
  try {
    event = parseJson("GPT-Live event", raw, serverEventSchema);
  } catch {
    return null;
  }
  const eventId = event.event_id ?? randomUUID();
  switch (event.type) {
    case "session.started":
      return { kind: "line", event: { type: "started", eventId } };
    case "session.paused":
      return { kind: "line", event: { type: "asleep", eventId } };
    case "session.resumed":
      return { kind: "line", event: { type: "awake", eventId } };
    case "session.commentary.appended":
      return {
        kind: "commentaryAck",
        ...(event.client_event_id ? { clientEventId: event.client_event_id } : {}),
      };
    case "session.input_transcript.delta":
      return typeof event.delta === "string"
        ? {
            kind: "line",
            event: {
              type: "heard",
              eventId,
              delta: event.delta,
              ...(event.start_ms !== undefined ? { startMs: event.start_ms } : {}),
              ...(event.end_ms !== undefined ? { endMs: event.end_ms } : {}),
            },
          }
        : null;
    case "session.output_transcript.delta":
      return typeof event.delta === "string"
        ? {
            kind: "line",
            event: {
              type: "said",
              eventId,
              delta: event.delta,
              ...(event.start_ms !== undefined ? { startMs: event.start_ms } : {}),
              ...(event.end_ms !== undefined ? { endMs: event.end_ms } : {}),
            },
          }
        : null;
    case "session.delegation.created":
      return event.delegation?.id
        ? {
            kind: "line",
            event: {
              type: "needsWork",
              eventId,
              delegationId: event.delegation.id,
              ...(event.offset_ms !== undefined ? { offsetMs: event.offset_ms } : {}),
            },
          }
        : null;
    case "session.usage.updated":
      return typeof event.usage?.seconds === "number"
        ? { kind: "line", event: { type: "usage", eventId, seconds: event.usage.seconds } }
        : null;
    case "session.closed":
      return {
        kind: "line",
        event: {
          type: "closed",
          eventId,
          ...(typeof event.usage?.seconds === "number" ? { seconds: event.usage.seconds } : {}),
          ...(event.reason ? { reason: event.reason } : {}),
        },
      };
    case "error": {
      const code = event.error?.code ?? undefined;
      const lineEvent: LineEvent = {
        type: "error",
        eventId,
        message: sanitizeErrorText(event.error?.message ?? "Voice line error", apiKey),
        ...(code ? { code } : {}),
      };
      if (code === "context_injection_incomplete") {
        const clientEventId = event.client_event_id ?? event.error?.client_event_id;
        return {
          kind: "commentaryIncomplete",
          ...(clientEventId ? { clientEventId } : {}),
          event: lineEvent,
        };
      }
      return { kind: "line", event: lineEvent };
    }
    default:
      return null;
  }
}

function buildCreateSessionBody(input: Omit<OpenVoiceLineInput, "apiKey">) {
  const historyItems: Array<{
    type: "message";
    role: "user" | "assistant" | "developer";
    content: Array<{ type: "input_text" | "output_text"; text: string }>;
  }> = input.history.map((line) => ({
    type: "message" as const,
    role: line.role,
    content: [
      {
        type: line.role === "user" ? ("input_text" as const) : ("output_text" as const),
        text: line.text,
      },
    ],
  }));
  if (input.openingDirective?.trim()) {
    historyItems.push({
      type: "message",
      role: "developer",
      content: [{ type: "input_text", text: input.openingDirective.trim() }],
    });
  }
  return {
    session: {
      model: GPT_LIVE_MODEL,
      instructions: input.persona,
      delegation: { type: "client" as const },
      audio: { output: { voice: input.voice } },
      speech_eagerness: input.speechEagerness,
      wake_policy: { type: "speech" as const },
      idle_timeout_s: STANDBY_IDLE_TIMEOUT_S,
      input: historyItems,
      client: {
        data_channel: {
          allowed_client_events: ["session.close"],
          allowed_server_events: [
            { type: "session.started" },
            { type: "session.paused" },
            { type: "session.resumed" },
            { type: "session.input_transcript.delta" },
            { type: "session.output_transcript.delta" },
            { type: "session.closed" },
            { type: "error" },
          ],
        },
      },
    },
    transport: {
      type: "webrtc" as const,
      sdp: input.offer,
    },
  };
}

function defaultSocket(url: string, headers: Record<string, string>): LiveSocket {
  return new WebSocket(url, { headers });
}

function gptLiveLine(options: GptLiveOptions): VoiceLine {
  const openSocket = options.createSocket ?? defaultSocket;

  const attachUrl = (sessionId: string) => `${ATTACH_BASE}/${encodeURIComponent(sessionId)}/attach`;

  async function closeSession(sessionId: string, apiKey: string): Promise<void> {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const socket = openSocket(attachUrl(sessionId), { Authorization: `Bearer ${apiKey}` });
      const timer = setTimeout(() => {
        try {
          socket.close();
        } catch {
          done();
          return;
        }
        done();
      }, CLOSE_TIMEOUT_MS);
      socket.on("open", () => {
        try {
          socket.send(JSON.stringify({ type: "session.close", event_id: randomUUID() }));
          socket.close();
        } catch {
          done();
          return;
        }
        done();
      });
      socket.on("error", () => done());
      socket.on("close", () => done());
    });
  }

  return {
    async open(input: OpenVoiceLineInput): Promise<OpenLine> {
      let response: Response;
      try {
        response = await guardedFetch(
          SESSIONS_URL,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${input.apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(buildCreateSessionBody(input)),
          },
          {
            allowPrivateNetwork: false,
            ...(options.send ? { send: options.send } : {}),
          },
        );
      } catch (error) {
        throw new VoiceLineError(
          "OPENAI_ERROR",
          `Could not reach OpenAI: ${sanitizeErrorText(errorText(error), input.apiKey)}`,
          502,
        );
      }
      const rawBody = await response.text();
      if (!response.ok) {
        throw mapHttpError(response.status, rawBody, input.apiKey);
      }
      let created: z.infer<typeof createSessionResponseSchema>;
      try {
        created = parseJson("GPT-Live session", rawBody, createSessionResponseSchema);
      } catch {
        throw new VoiceLineError(
          "OPENAI_ERROR",
          "OpenAI returned an unexpected live session response.",
          502,
        );
      }
      const sessionId = created.session.id;
      const answer = created.transport.sdp;

      const socket = openSocket(attachUrl(sessionId), {
        Authorization: `Bearer ${input.apiKey}`,
      });
      const listeners = new Set<(event: LineEvent) => void>();
      const pending: string[] = [];
      const pendingSpeech = new Map<string, PendingSpeech>();
      const incompleteSpeech = new Map<string, PendingSpeech>();
      let open = socket.readyState === WebSocket.OPEN;
      let closed = false;
      let emittedClose = false;
      const finalized = Promise.withResolvers<void>();

      const emit = (event: LineEvent) => {
        for (const listener of [...listeners]) {
          try {
            listener(event);
          } catch (error) {
            logger.warn({ error, sessionId }, "GPT-Live event listener failed");
          }
        }
      };

      const sendPayload = (payload: Record<string, unknown>) => {
        if (closed) return;
        const encoded = JSON.stringify(payload);
        if (open && socket.readyState === WebSocket.OPEN) {
          socket.send(encoded);
        } else {
          pending.push(encoded);
        }
      };

      await new Promise<void>((resolve, reject) => {
        let attached = false;
        const onOpen = () => {
          open = true;
          for (const queued of pending.splice(0)) {
            if (socket.readyState === WebSocket.OPEN) socket.send(queued);
          }
          if (!attached) {
            attached = true;
            resolve();
          }
        };
        if (open) onOpen();
        socket.on("open", onOpen);
        socket.on("message", (data) => {
          const parsed = parseServerMessage(rawToString(data), input.apiKey);
          if (!parsed) return;
          if (parsed.kind === "commentaryAck") {
            if (parsed.clientEventId) {
              pendingSpeech.delete(parsed.clientEventId);
              incompleteSpeech.delete(parsed.clientEventId);
            } else {
              const firstKey = pendingSpeech.keys().next().value;
              if (firstKey !== undefined) pendingSpeech.delete(firstKey);
            }
            return;
          }
          if (parsed.kind === "commentaryIncomplete") {
            if (parsed.clientEventId) {
              const entry = pendingSpeech.get(parsed.clientEventId);
              if (entry) {
                pendingSpeech.delete(parsed.clientEventId);
                incompleteSpeech.set(parsed.clientEventId, entry);
              }
            }
            emit(parsed.event);
            return;
          }
          if (parsed.event.type === "closed") {
            emittedClose = true;
            finalized.resolve();
          }
          emit(parsed.event);
        });
        socket.on("error", (error) => {
          const clean = sanitizeErrorText(errorText(error), input.apiKey);
          if (!attached) {
            attached = true;
            closed = true;
            void closeSession(sessionId, input.apiKey).catch((closeError: unknown) =>
              logger.debug(
                { error: closeError, sessionId },
                "GPT-Live cleanup after attach failure failed",
              ),
            );
            reject(
              new VoiceLineError("OPENAI_ERROR", `Could not attach voice sideband: ${clean}`, 502),
            );
            return;
          }
          emit({ type: "error", message: clean });
        });
        socket.on("close", () => {
          closed = true;
          open = false;
          finalized.resolve();
          if (!attached) {
            attached = true;
            void closeSession(sessionId, input.apiKey).catch((closeError: unknown) =>
              logger.debug(
                { error: closeError, sessionId },
                "GPT-Live cleanup after attach failure failed",
              ),
            );
            reject(
              new VoiceLineError(
                "OPENAI_ERROR",
                "Voice sideband closed before attaching to the session.",
                502,
              ),
            );
            return;
          }
          if (!emittedClose) {
            emittedClose = true;
            emit({ type: "closed" });
          }
        });
      });

      return {
        sessionId,
        answer,
        transport: "webrtc",
        onEvent(listener) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
        say(text, about) {
          const eventId = randomUUID();
          pendingSpeech.set(eventId, { text, ...(about ? { about } : {}) });
          sendPayload({
            type: "session.commentary.append",
            event_id: eventId,
            delegation_id: about ?? null,
            content: text,
          });
        },
        note(text, about) {
          sendPayload({
            type: "session.thinking.append",
            event_id: randomUUID(),
            delegation_id: about ?? null,
            content: text,
          });
        },
        direct(text) {
          sendPayload({
            type: "session.instructions.append",
            event_id: randomUUID(),
            delegation_id: null,
            content: text,
          });
        },
        undelivered() {
          return [...incompleteSpeech.values(), ...pendingSpeech.values()];
        },
        async close() {
          if (closed) return;
          closed = true;
          emittedClose = true;
          try {
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "session.close", event_id: randomUUID() }));
              const giveUp = setTimeout(finalized.resolve, FINALIZE_TIMEOUT_MS);
              await finalized.promise;
              clearTimeout(giveUp);
            }
          } finally {
            try {
              socket.close();
            } catch (error) {
              logger.debug({ error, sessionId }, "GPT-Live socket close failed");
            }
          }
        },
      };
    },
    closeSession,
  };
}

export interface OpenAiOptions extends GptLiveOptions {
  resolveKey?: (accountId: string) => Promise<string | undefined>;
}

export function openai(options: OpenAiOptions = {}): VoiceProvider<"openai"> {
  return {
    name: "openai",
    rates: { activePerSecond: 0.05 / 60, standbyPerSecond: 0.02 / 60 },
    ...gptLiveLine(options),
    async credential() {
      const accountId = chosenOpenAiAccountId(readCallSettings());
      if (!accountId) {
        throw Boom.conflict(
          "Pick an OpenAI account with a saved API key in Settings → Features.",
          undefined,
          "NO_ACCOUNT",
        );
      }
      const apiKey = await resolveOpenAiCallKey(accountId, options.resolveKey);
      if (!apiKey) {
        throw Boom.conflict(
          "Could not read the saved OpenAI key. Check Settings → Models.",
          undefined,
          "ACCOUNT_LOCKED",
        );
      }
      return apiKey;
    },
  };
}
