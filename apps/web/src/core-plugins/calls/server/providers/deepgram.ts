import { randomUUID } from "node:crypto";
import { WebSocket, type RawData } from "ws";
import { z } from "zod";
import { errorText, parseJson } from "@tiny-agents/std";
import { secretRedactor } from "@tiny-agents/agent";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { DEEPGRAM_THINK_PRESETS, type SpeechEagerness } from "../../contract";
import {
  VoiceLineError,
  type LineEvent,
  type LineSignal,
  type OpenLine,
  type OpenVoiceLineInput,
  type PendingSpeech,
  type VoiceLine,
} from "../voice-line";
import type { VoiceProvider } from "../voice-provider";
import { readDeepgramKeyRef, resolveDeepgramCallKey } from "./deepgram.key";

const DEEPGRAM_CONVERSE_URL = "wss://agent.deepgram.com/v1/agent/converse";
export const DEEPGRAM_DELEGATE_FUNCTION = "delegate_to_bot";
const DELEGATE_RESPONSE =
  "Delegated. The owner's assistant agent is on it and its result will arrive as a system message. Acknowledge in a few words, then wait.";
const KEEP_ALIVE_MS = 8_000;
const CONNECT_TIMEOUT_MS = 10_000;
const DEEPGRAM_SLEEP_AFTER_MS = 60_000;
const MAX_PROMPT_CHARS = 25_000;

export interface MediaSocket {
  readonly readyState: number;
  send(data: string | Buffer, options?: { binary?: boolean }): void;
  close(code?: number, reason?: string): void;
  on(event: "open", listener: () => void): void;
  on(event: "message", listener: (data: RawData, isBinary: boolean) => void): void;
  on(event: "close", listener: (code: number, reason: Buffer) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  on(event: "unexpected-response", listener: (status: number) => void): void;
}

export interface DeepgramOptions {
  createSocket?: (url: string, headers: Record<string, string>) => MediaSocket;
  keepAliveMs?: number;
  connectTimeoutMs?: number;
  now?: () => number;
  sleepAfterMs?: number;
}

const serverMessageSchema = z.looseObject({
  type: z.string(),
  request_id: z.string().optional(),
  role: z.string().optional(),
  content: z.string().optional(),
  conversational_behavior: z.string().optional(),
  code: z.string().optional(),
  description: z.string().optional(),
  functions: z
    .array(
      z.looseObject({
        id: z.string().optional(),
        name: z.string().optional(),
        client_side: z.boolean().optional(),
      }),
    )
    .optional(),
});

const EAGERNESS: Record<SpeechEagerness, { eot: number; eager: number; timeoutMs: number }> = {
  low: { eot: 0.85, eager: 0.7, timeoutMs: 5_000 },
  medium: { eot: 0.7, eager: 0.5, timeoutMs: 5_000 },
  high: { eot: 0.55, eager: 0.35, timeoutMs: 2_500 },
};

function sanitize(text: string, apiKey: string): string {
  const withoutKey = apiKey ? text.split(apiKey).join("[redacted]") : text;
  return secretRedactor.scrub(withoutKey).slice(0, 240);
}

function thinkPresetFor(id: string) {
  return DEEPGRAM_THINK_PRESETS.find((preset) => preset.id === id) ?? DEEPGRAM_THINK_PRESETS[0]!;
}

export function buildSettingsMessage(input: OpenVoiceLineInput) {
  const prompt = [
    input.persona.trim(),
    ...(input.openingSpeech?.length ? [] : [input.openingDirective?.trim()]),
  ]
    .filter((part): part is string => Boolean(part))
    .join("\n\n");
  const eagerness = EAGERNESS[input.speechEagerness];
  const speakModel = input.voice;
  const speak =
    speakModel.startsWith("aura-") || speakModel === "aura"
      ? { provider: { type: "deepgram", version: "v1", model: speakModel } }
      : { provider: { type: "deepgram", version: "v2", model: speakModel } };
  return {
    type: "Settings",
    audio: {
      input: { encoding: "linear16", sample_rate: 24_000 },
      output: { encoding: "linear16", sample_rate: 24_000, container: "none" },
    },
    agent: {
      ...(input.history.length > 0
        ? {
            context: {
              messages: input.history.map((line) => ({
                type: "History",
                role: line.role,
                content: line.text,
              })),
            },
          }
        : {}),
      ...(input.greeting?.trim() ? { greeting: input.greeting.trim() } : {}),
      listen: {
        provider: {
          type: "deepgram",
          version: "v2",
          model: "flux-general-en",
          eot_threshold: eagerness.eot,
          eager_eot_threshold: eagerness.eager,
          eot_timeout_ms: eagerness.timeoutMs,
        },
      },
      think: {
        provider: thinkPresetFor(input.thinkModel ?? "").provider,
        prompt: prompt.slice(0, MAX_PROMPT_CHARS),
        functions: [
          {
            name: DEEPGRAM_DELEGATE_FUNCTION,
            description:
              "Hand the owner's request to their assistant agent, which can look things up, run tools and change files. Call it whenever the owner asks you to do real work. Not for small talk or things you can answer yourself.",
            parameters: {
              type: "object",
              properties: {
                request: {
                  type: "string",
                  description: "The owner's request in their own words",
                },
              },
              required: ["request"],
            },
            defer_until_eot: true,
          },
        ],
      },
      speak,
    },
  };
}

function mapHandshakeStatus(status: number): VoiceLineError {
  if (status === 401 || status === 403) {
    return new VoiceLineError(
      "ACCOUNT_LOCKED",
      "Deepgram rejected the saved API key. Check it in Settings → Features.",
      409,
    );
  }
  if (status === 402) {
    return new VoiceLineError(
      "NO_CREDIT",
      "Your Deepgram account is out of credit. Add credit on Deepgram and try again.",
      402,
    );
  }
  if (status === 429) {
    return new VoiceLineError(
      "RATE_LIMITED",
      "Deepgram rate limited voice calls. Wait a moment and try again.",
      429,
    );
  }
  return new VoiceLineError(
    "DEEPGRAM_ERROR",
    `Deepgram refused the voice line (HTTP ${status}).`,
    502,
  );
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data as ArrayBuffer);
}

function defaultSocket(url: string, headers: Record<string, string>): MediaSocket {
  return new WebSocket(url, { headers });
}

function deepgramLine(options: DeepgramOptions): VoiceLine {
  const openSocket = options.createSocket ?? defaultSocket;
  const keepAliveMs = options.keepAliveMs ?? KEEP_ALIVE_MS;
  const now = options.now ?? (() => Date.now());
  const sleepAfterMs = options.sleepAfterMs ?? DEEPGRAM_SLEEP_AFTER_MS;

  return {
    async open(input: OpenVoiceLineInput): Promise<OpenLine> {
      const socket = openSocket(DEEPGRAM_CONVERSE_URL, { Authorization: `Token ${input.apiKey}` });
      const listeners = new Set<(event: LineEvent) => void>();
      const audioListeners = new Set<(chunk: Buffer) => void>();
      const signalListeners = new Set<(signal: LineSignal) => void>();
      const pendingSpeech: PendingSpeech[] = [];
      const refusedSpeech: PendingSpeech[] = [];
      let closed = false;
      let ready = false;
      let sessionId: string = randomUUID();
      let lastAudioSentAt = now();
      let keepAlive: ReturnType<typeof setInterval> | undefined;
      let asleep = false;
      let standingBy = false;
      let heldAwake = false;
      let sleepTimer: ReturnType<typeof setTimeout> | undefined;
      let lastThinkWarning: string | null = null;

      const sleep = () => {
        if (closed || asleep || heldAwake) return;
        asleep = true;
        standingBy = true;
        if (sleepTimer) clearTimeout(sleepTimer);
        if (keepAlive) clearInterval(keepAlive);
        emit({ type: "asleep", eventId: randomUUID() });
        closed = true;
        try {
          socket.close(1000, "standby");
        } catch (error) {
          logger.debug({ error, sessionId }, "Deepgram socket close on standby failed");
        }
      };

      const stayAwake = () => {
        if (!ready || asleep || closed) return;
        if (sleepTimer) clearTimeout(sleepTimer);
        sleepTimer = setTimeout(sleep, sleepAfterMs);
        sleepTimer.unref?.();
      };

      const emit = (event: LineEvent) => {
        for (const listener of [...listeners]) {
          try {
            listener(event);
          } catch (error) {
            logger.warn({ error, sessionId }, "Deepgram event listener failed");
          }
        }
      };
      const signal = (name: LineSignal) => {
        for (const listener of [...signalListeners]) listener(name);
      };
      const send = (payload: Record<string, unknown>) => {
        if (closed || socket.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify(payload));
      };

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let settingsSent = false;
        const sendSettings = () => {
          if (settingsSent || closed) return;
          settingsSent = true;
          send(buildSettingsMessage(input));
        };
        const fail = (error: VoiceLineError) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          closed = true;
          try {
            socket.close();
          } catch (closeError) {
            logger.debug({ error: closeError, sessionId }, "Deepgram socket close failed");
          }
          reject(error);
        };
        const timer = setTimeout(() => {
          fail(new VoiceLineError("DEEPGRAM_ERROR", "Deepgram did not answer in time.", 502));
        }, options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS);

        const onMessage = (raw: string) => {
          let message: z.infer<typeof serverMessageSchema>;
          try {
            message = parseJson("Deepgram event", raw, serverMessageSchema);
          } catch {
            return;
          }
          if (message.request_id) sessionId = message.request_id;
          switch (message.type) {
            case "Welcome":
              sendSettings();
              return;
            case "SettingsApplied":
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                ready = true;
                keepAlive = setInterval(() => {
                  if (closed) return;
                  if (now() - lastAudioSentAt >= keepAliveMs) send({ type: "KeepAlive" });
                }, keepAliveMs);
                keepAlive.unref?.();
                stayAwake();
                resolve();
              }
              return;
            case "ConversationText":
              if (typeof message.content !== "string" || !message.content.trim()) return;
              if (message.conversational_behavior !== "presence_check") stayAwake();
              emit(
                message.role === "user"
                  ? { type: "heard", eventId: randomUUID(), delta: message.content, complete: true }
                  : { type: "said", eventId: randomUUID(), delta: message.content, complete: true },
              );
              return;
            case "UserStartedSpeaking":
              stayAwake();
              signal("userStartedSpeaking");
              return;
            case "AgentStartedSpeaking":
              signal("agentStartedSpeaking");
              return;
            case "AgentAudioDone":
              pendingSpeech.length = 0;
              signal("agentAudioDone");
              return;
            case "FunctionCallRequest":
              stayAwake();
              for (const call of message.functions ?? []) {
                const id = call.id ?? randomUUID();
                if (call.name === DEEPGRAM_DELEGATE_FUNCTION) {
                  emit({ type: "needsWork", eventId: randomUUID(), delegationId: id });
                  send({
                    type: "FunctionCallResponse",
                    id,
                    name: DEEPGRAM_DELEGATE_FUNCTION,
                    content: DELEGATE_RESPONSE,
                  });
                } else {
                  emit({
                    type: "error",
                    message: `Deepgram asked for an unknown function: ${call.name ?? "?"}`,
                    code: "NON_EXISTENT_FUNCTION_CALLED",
                  });
                  send({
                    type: "FunctionCallResponse",
                    id,
                    name: call.name ?? "",
                    content: "That function does not exist.",
                  });
                }
              }
              return;
            case "FunctionCallCancelled":
              for (const call of message.functions ?? []) {
                emit({
                  type: "error",
                  message: "Deepgram discarded a hand-off because the owner kept talking.",
                  code: "FUNCTION_CALL_CANCELLED",
                  ...(call.id ? { eventId: `cancelled:${call.id}` } : {}),
                });
              }
              return;
            case "InjectionRefused": {
              const oldest = pendingSpeech.shift();
              if (oldest) refusedSpeech.push(oldest);
              return;
            }
            case "Warning": {
              const warningDescription = sanitize(message.description ?? "", input.apiKey);
              if (message.code === "THINK_REQUEST_FAILED" && warningDescription) {
                lastThinkWarning = warningDescription;
              }
              logger.warn(
                {
                  code: message.code,
                  description: warningDescription,
                },
                "Calls: Deepgram warning",
              );
              return;
            }
            case "Error": {
              const rawDescription = sanitize(
                message.description ?? "Deepgram voice agent error",
                input.apiKey,
              );
              const description =
                message.code === "FAILED_TO_THINK" && lastThinkWarning
                  ? `${rawDescription} (${lastThinkWarning})`
                  : rawDescription;
              if (message.code === "FAILED_TO_THINK") lastThinkWarning = null;
              if (!settled) {
                fail(new VoiceLineError("DEEPGRAM_ERROR", description, 502));
                return;
              }
              emit({
                type: "error",
                eventId: randomUUID(),
                code: message.code ?? "DEEPGRAM_ERROR",
                message: description,
              });
              return;
            }
            default:
              return;
          }
        };

        socket.on("message", (data, isBinary) => {
          if (isBinary) {
            if (!ready) return;
            const chunk = rawToBuffer(data);
            for (const listener of [...audioListeners]) listener(chunk);
            return;
          }
          onMessage(rawToBuffer(data).toString("utf8"));
        });
        socket.on("unexpected-response", (status: number) => fail(mapHandshakeStatus(status)));
        socket.on("error", (error) => {
          const clean = sanitize(errorText(error), input.apiKey);
          if (!settled) {
            fail(new VoiceLineError("DEEPGRAM_ERROR", `Could not reach Deepgram: ${clean}`, 502));
            return;
          }
          emit({ type: "error", message: clean });
        });
        socket.on("close", (code, reason) => {
          if (!settled) {
            fail(
              new VoiceLineError(
                "DEEPGRAM_ERROR",
                "Deepgram closed the voice line before it was ready.",
                502,
              ),
            );
            return;
          }
          closed = true;
          if (standingBy) return;
          emit({
            type: "closed",
            reason: reason.length > 0 ? reason.toString("utf8") : `code_${code}`,
          });
        });
      });

      const line: OpenLine = {
        sessionId,
        answer: "",
        transport: "ws",
        media: {
          sendAudio(chunk) {
            if (closed) return;
            lastAudioSentAt = now();
            socket.send(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength), {
              binary: true,
            });
          },
          onAudio(listener) {
            audioListeners.add(listener);
            return () => void audioListeners.delete(listener);
          },
          onSignal(listener) {
            signalListeners.add(listener);
            return () => void signalListeners.delete(listener);
          },
        },
        onEvent(listener) {
          listeners.add(listener);
          return () => void listeners.delete(listener);
        },
        say(text, about) {
          stayAwake();
          const entry: PendingSpeech = { text, ...(about ? { about } : {}) };
          pendingSpeech.push(entry);
          send({ type: "InjectAgentMessage", message: text, behavior: "queue" });
        },
        note(text) {
          stayAwake();
          send({
            type: "UpdatePrompt",
            prompt: `[Background update. Later updates replace this one.] ${text}`,
          });
        },
        direct(text) {
          stayAwake();
          send({ type: "UpdatePrompt", prompt: text });
        },
        undelivered() {
          return [...refusedSpeech.splice(0), ...pendingSpeech];
        },
        keepAwake(held) {
          heldAwake = held;
          stayAwake();
        },
        async close() {
          if (closed) return;
          closed = true;
          if (sleepTimer) clearTimeout(sleepTimer);
          if (keepAlive) clearInterval(keepAlive);
          try {
            socket.close(1000, "owner_hangup");
          } catch (error) {
            logger.debug({ error, sessionId }, "Deepgram socket close failed");
          }
        },
      };
      for (const item of input.openingSpeech ?? []) line.say(item.text, item.about);
      return line;
    },
  };
}

export function deepgram(options: DeepgramOptions = {}): VoiceProvider<"deepgram"> {
  return {
    name: "deepgram",
    rates: { activePerSecond: 0.075 / 60, standbyPerSecond: 0 },
    ...deepgramLine(options),
    async credential() {
      if (!readDeepgramKeyRef()) {
        throw Boom.conflict(
          "Add your Deepgram API key in Settings → Features before starting a call.",
          undefined,
          "NO_ACCOUNT",
        );
      }
      const apiKey = await resolveDeepgramCallKey();
      if (!apiKey) {
        throw Boom.conflict(
          "Could not read the saved Deepgram key. Check Settings → Features.",
          undefined,
          "ACCOUNT_LOCKED",
        );
      }
      return apiKey;
    },
  };
}
