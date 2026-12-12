import { z } from "zod";
import type {
  CodeWorker,
  ModelOption,
  WorkerStart,
  WorkerState,
} from "@tiny-agents/code/contracts";
import { createMcpClient, type McpOptions } from "./mcp";

export type T3CodeWorkerOptions = McpOptions;

const ThreadStatus = z.enum([
  "idle",
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
  "completed",
  "interrupted",
  "failed",
  "cancelled",
  "rolled_back",
]);
const STATES: Record<z.infer<typeof ThreadStatus>, WorkerState> = {
  idle: "idle",
  preparing: "queued",
  queued: "queued",
  starting: "running",
  running: "running",
  waiting: "running",
  completed: "idle",
  interrupted: "cancelled",
  cancelled: "cancelled",
  rolled_back: "cancelled",
  failed: "failed",
};

const Launched = z.object({ threadId: z.string().min(1), link: z.string().optional() });

const Sent = z.object({ runId: z.string(), delivery: z.string() });

const Interrupted = z.object({ status: z.string() });

const PullRequest = z.object({ url: z.string() });

const ThreadRead = z.object({
  thread: z.object({
    status: ThreadStatus,
    link: z.string().optional(),
    latestRunId: z.string().nullable(),
    branch: z.string().nullable(),
    pendingRequestCount: z.number(),
    linkedPullRequest: PullRequest.nullable(),
    pullRequests: z.array(PullRequest).optional(),
  }),
  items: z.array(
    z.object({
      position: z.number(),
      runId: z.string().nullable(),
      type: z.string(),
      text: z.string().nullable(),
    }),
  ),
});

const Capabilities = z.object({
  providers: z.array(
    z.object({
      providerInstanceId: z.string(),
      displayName: z.string().nullable(),
      models: z.array(z.object({ id: z.string(), label: z.string().optional() })),
      constraints: z.array(z.string()),
    }),
  ),
});

function promptOf(input: WorkerStart): string {
  return [
    `You are working on the repository ${input.repo} for an orchestrator that reads your final message.`,
    `- Work on the branch ${input.branch}, which was created from ${input.baseRef}. This checkout is already on it.`,
    `- Commit your work on ${input.branch} and push that branch to the repository's remote.`,
    "- Do not open a pull request. The orchestrator opens it.",
    "- End with a short summary of what changed and how you verified it.",
    "",
    input.brief,
  ].join("\n");
}

function modelSelectionOf(model: string): { instanceId: string; model: string } {
  const slash = model.indexOf("/");
  if (slash <= 0 || slash === model.length - 1) {
    throw new Error(
      `T3 Code needs a model written as provider/model, but got "${model}". Pick one from the model list, or leave it empty to use the T3 Code project's default model.`,
    );
  }
  return { instanceId: model.slice(0, slash), model: model.slice(slash + 1) };
}

export function createT3CodeWorker(options: T3CodeWorkerOptions): CodeWorker {
  const mcp = createMcpClient(options);

  return {
    id: "t3code",
    label: "T3 Code",
    capabilities: { cancel: true, steer: true, idempotentStart: true },
    binding: {
      label: "T3 Code project",
      hint: "The project id T3 Code prints when you run `t3 project add <path>` on its machine (its t3_project_list tool lists existing ids). The project must be a checkout of this same repository.",
      placeholder: "c8bece40-da18-4c2a-b34f-fce5a5735b04",
    },

    problem() {
      const missing = [
        ...(options.url()?.trim() ? [] : ["the server URL"]),
        ...(options.token()?.trim() ? [] : ["a token"]),
      ];
      if (missing.length === 0) return undefined;
      return `T3 Code needs ${missing.join(" and ")}. Add ${missing.length === 2 ? "them" : "it"} in Settings, Code.`;
    },

    async start(input) {
      const launched = await mcp.call(
        "t3_thread_launch",
        {
          projectId: input.binding,
          title: input.title.trim() || input.branch,
          workspaceStrategy: {
            type: "worktree",
            baseRef: input.baseRef,
            branch: input.branch,
            startFromOrigin: true,
          },
          message: promptOf(input),
          clientRequestId: input.key,
          ...(input.model ? { modelSelection: modelSelectionOf(input.model) } : {}),
        },
        Launched,
      );
      return { ref: launched.threadId, ...(launched.link ? { url: launched.link } : {}) };
    },

    async send(ref, message, { key, steer }) {
      await mcp.call(
        "t3_thread_send",
        { threadId: ref, message, mode: steer ? "auto" : "queue", clientRequestId: key },
        Sent,
      );
    },

    async status(ref) {
      const { thread } = await mcp.call("t3_thread_read", { threadId: ref, limit: 1 }, ThreadRead);
      const state = STATES[thread.status];
      if (thread.pendingRequestCount > 0 && (state === "running" || state === "queued")) {
        return {
          state: "needs_input",
          note: `T3 Code is waiting for an approval or an answer. Reply in T3 Code${thread.link ? `: ${thread.link}` : "."}`,
        };
      }
      if (state !== "failed") return { state };
      const activity = await mcp.call(
        "t3_thread_read",
        { threadId: ref, view: "activity", limit: 20, maxCharsPerItem: 2000 },
        ThreadRead,
      );
      const note = activity.items.findLast((item) => item.type === "error" && item.text)?.text;
      return { state, ...(note ? { note } : {}) };
    },

    async result(ref) {
      const { thread, items } = await mcp.call(
        "t3_thread_read",
        { threadId: ref, limit: 10, maxCharsPerItem: 20_000 },
        ThreadRead,
      );
      const replies = items
        .filter((item) => item.type === "assistant_message" && item.text)
        .toSorted((a, b) => a.position - b.position);
      const final = replies.findLast((item) => item.runId === thread.latestRunId) ?? replies.at(-1);
      const pullRequestUrl = thread.linkedPullRequest?.url ?? thread.pullRequests?.[0]?.url;
      return {
        summary: final?.text ?? "T3 Code finished without a final message.",
        ...(thread.branch ? { branch: thread.branch } : {}),
        ...(pullRequestUrl ? { pullRequestUrl } : {}),
      };
    },

    async cancel(ref) {
      await mcp.call("t3_thread_interrupt", { threadId: ref, stop: true }, Interrupted);
    },

    async models() {
      const { providers } = await mcp.call("orchestrator_capabilities", {}, Capabilities);
      return providers.flatMap((provider) =>
        provider.models.map((model): ModelOption => ({
          id: `${provider.providerInstanceId}/${model.id}`,
          label: `${provider.displayName ?? provider.providerInstanceId}: ${model.label ?? model.id}`,
          ready: provider.constraints.length === 0,
        })),
      );
    },
  };
}
