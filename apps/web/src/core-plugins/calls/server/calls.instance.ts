import type { AgentRuntime } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import { app } from "../../../server/app-root";
import { botChannel } from "../../../server/api/bots/bots.channel";
import { getAgentRuntime } from "../../../server/api/bots/bots.runtime";
import { CallController } from "./call-controller";
import { issueCallMediaTicket } from "./calls.ws";
import { deepgram } from "./providers/deepgram";
import { local } from "./providers/local";
import { openai } from "./providers/openai";

const STATE_KEY = "calls.controller";

export function createCallController(input: {
  runtime: AgentRuntime;
  channel: Channel;
}): CallController {
  return new CallController({
    providers: [openai(), deepgram(), local()],
    issueMediaTicket: issueCallMediaTicket,
    runtime: input.runtime,
    channel: input.channel,
  });
}

export function peekCallController(): CallController | undefined {
  return app().pluginState.get(STATE_KEY) as CallController | undefined;
}

export function getCallController(): CallController {
  const existing = peekCallController();
  if (existing) return existing;
  const runtime = getAgentRuntime();
  const created = createCallController({ runtime, channel: botChannel(runtime) });
  app().pluginState.set(STATE_KEY, created);
  return created;
}

export function setCallController(controller: CallController | undefined): void {
  if (controller) app().pluginState.set(STATE_KEY, controller);
  else app().pluginState.delete(STATE_KEY);
}
