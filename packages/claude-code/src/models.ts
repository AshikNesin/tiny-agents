import { claudeCodeModelsResultSchema, type ClaudeCodeModel } from "@tiny-agents/claude-worker";
import {
  connectWorker,
  type ConnectionTimings,
  type WebSocketLike,
  type WorkerTarget,
} from "@tiny-agents/claude-worker/client";
import { claudePlanModels, DiscoveryError, type DiscoveredModel } from "@tiny-agents/models";

export type { ClaudeCodeModel } from "@tiny-agents/claude-worker";

export async function discoverClaudePlan(
  list: () => Promise<ClaudeCodeModel[]>,
): Promise<DiscoveredModel[]> {
  let listed: ClaudeCodeModel[];
  try {
    listed = await list();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new DiscoveryError("unreachable", `Claude Code could not list its models: ${detail}`);
  }
  const models = claudePlanModels(listed);
  if (models.length === 0) throw new DiscoveryError("invalid", "Claude Code listed no models.");
  return models;
}

const LIST_TIMEOUT_MS = 60_000;

export interface ListClaudeCodeModelsOptions {
  timeoutMs?: number;
  timings?: Partial<ConnectionTimings>;
  connect?: (target: WorkerTarget) => WebSocketLike;
}

export async function listClaudeCodeModels(
  resolveTarget: () => Promise<WorkerTarget>,
  options: ListClaudeCodeModelsOptions = {},
): Promise<ClaudeCodeModel[]> {
  const connection = connectWorker(resolveTarget, {
    sessions: { event: "event", resume: "resume", join: "now" },
    onMessage: () => {},
    ...(options.timings ? { timings: options.timings } : {}),
    ...(options.connect ? { socket: options.connect } : {}),
  });
  try {
    const result = await connection.request(
      { type: "models" },
      { timeoutMs: options.timeoutMs ?? LIST_TIMEOUT_MS },
    );
    const parsed = claudeCodeModelsResultSchema.safeParse(result);
    if (!parsed.success) throw new Error("The Claude worker sent an unreadable model list.");
    return parsed.data.models;
  } finally {
    connection.close();
  }
}
