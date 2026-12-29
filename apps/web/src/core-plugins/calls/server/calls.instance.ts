import { app } from "../../../server/app-root";
import { botChannel } from "../../../server/api/bots/bots.channel";
import { getAgentRuntime } from "../../../server/api/bots/bots.runtime";
import { CallController } from "./call-controller";
import { createDeepgramVoiceLine } from "./deepgram";
import { createGptLiveVoiceLine } from "./gpt-live";
import { createPiSpeechVoiceLine } from "./pi-speech";
import { issueCallMediaTicket } from "./calls.ws";

const STATE_KEY = "calls.controller";

export function peekCallController(): CallController | undefined {
  return app().pluginState.get(STATE_KEY) as CallController | undefined;
}

export function getCallController(): CallController {
  const existing = peekCallController();
  if (existing) return existing;
  const runtime = getAgentRuntime();
  const created = new CallController({
    voiceLine: createGptLiveVoiceLine(),
    deepgramVoiceLine: createDeepgramVoiceLine(),
    piSpeechVoiceLine: createPiSpeechVoiceLine(),
    issueMediaTicket: issueCallMediaTicket,
    runtime,
    channel: botChannel(runtime),
  });
  app().pluginState.set(STATE_KEY, created);
  return created;
}

export function setCallController(controller: CallController | undefined): void {
  if (controller) app().pluginState.set(STATE_KEY, controller);
  else app().pluginState.delete(STATE_KEY);
}
