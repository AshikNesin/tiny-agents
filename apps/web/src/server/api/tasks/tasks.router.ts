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
  "You may also be given the owner's recent tasks and the bot that took each; a request like " +
  "one of those belongs with the same bot. Reply with only the number of the one bot that " +
  "should take the request. When a second bot would also fit, add its number after a comma, " +
  "as in `2,5`. Reply 0 when no bot's area covers it. Do not explain.";

function candidateLine(candidate: RouteCandidate, index: number): string {
  const about = candidate.description.trim() || "no description";
  const repo = candidate.repo ? ` Works in the repository ${candidate.repo}.` : "";
  return `${index + 1}. ${candidate.name}: ${about}.${repo}`;
}

export interface Route {
  best: number;
  second?: number;
}

export function parseRoute(reply: string, count: number): Route | undefined {
  const picks = (reply.match(/\d+/g) ?? [])
    .map(Number)
    .filter((picked) => picked >= 1 && picked <= count)
    .map((picked) => picked - 1);
  const [best, next] = picks;
  if (best === undefined || /^\D*0\b/.test(reply)) return undefined;
  return next !== undefined && next !== best ? { best, second: next } : { best };
}

export interface Routed {
  botId: string;
  alternativeId?: string;
}

export interface RecentTask {
  title: string;
  bot: string;
}

export async function routeRequest(
  text: string,
  candidates: readonly RouteCandidate[],
  sideCaller: SideCaller | undefined,
  recent: readonly RecentTask[] = [],
): Promise<Routed | undefined> {
  if (candidates.length === 0 || !sideCaller) return undefined;
  const reply = await sideCaller.complete({
    role: "chat_title",
    system: SYSTEM,
    user: [
      `Bots:\n${candidates.map(candidateLine).join("\n")}`,
      ...(recent.length
        ? [`Recent tasks:\n${recent.map((task) => `- ${task.title} → ${task.bot}`).join("\n")}`]
        : []),
      `Request:\n${text.slice(0, REQUEST_CHARS)}`,
    ].join("\n\n"),
    timeoutMs: ROUTE_TIMEOUT_MS,
    label: "task router",
  });
  if (reply === undefined) return undefined;
  const route = parseRoute(reply, candidates.length);
  const best = route && candidates[route.best];
  if (!best) return undefined;
  const second = route.second === undefined ? undefined : candidates[route.second];
  return { botId: best.id, ...(second ? { alternativeId: second.id } : {}) };
}
