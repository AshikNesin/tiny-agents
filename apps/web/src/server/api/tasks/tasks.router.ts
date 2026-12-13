import type { SideCaller } from "../bots/side-call";

export interface RouteCandidate {
  id: string;
  name: string;
  description: string;
  repo?: string;
}

const ROUTE_TIMEOUT_MS = 8_000;
const REQUEST_CHARS = 2_000;

const SYSTEM =
  "You route one request from the owner to the bot whose area covers it. You are given a " +
  "numbered list of bots, each with what it is for and the repository it works in, if any. " +
  "Reply with only the number of the one bot that should take the request. Reply 0 when no " +
  "bot's area covers it. Do not explain.";

function candidateLine(candidate: RouteCandidate, index: number): string {
  const about = candidate.description.trim() || "no description";
  const repo = candidate.repo ? ` Works in the repository ${candidate.repo}.` : "";
  return `${index + 1}. ${candidate.name}: ${about}.${repo}`;
}

export function parseRoute(reply: string, count: number): number | undefined {
  const match = /\d+/.exec(reply);
  if (!match) return undefined;
  const picked = Number(match[0]);
  return picked >= 1 && picked <= count ? picked - 1 : undefined;
}

export async function routeRequest(
  text: string,
  candidates: readonly RouteCandidate[],
  sideCaller: SideCaller | undefined,
): Promise<string | undefined> {
  if (candidates.length === 0 || !sideCaller) return undefined;
  const reply = await sideCaller.complete({
    role: "chat_title",
    system: SYSTEM,
    user: `Bots:\n${candidates.map(candidateLine).join("\n")}\n\nRequest:\n${text.slice(0, REQUEST_CHARS)}`,
    timeoutMs: ROUTE_TIMEOUT_MS,
    label: "task router",
  });
  if (reply === undefined) return undefined;
  const index = parseRoute(reply, candidates.length);
  return index === undefined ? undefined : candidates[index]?.id;
}
