import { z } from "zod";
import type {
  CodeWorker,
  ModelOption,
  WorkerStart,
  WorkerState,
} from "@tiny-agents/code/contracts";
import { createMcpClient, type McpOptions } from "./mcp";
import { createOrchestrator, isOrchestratorRef } from "./orchestrator";

export { mcpEndpoint } from "./mcp";
export { ORCHESTRATOR_OUTPUT_SCHEMA } from "./orchestrator";

export interface T3CodeWorkerOptions extends McpOptions {
  orchestratorThread?: () => string | undefined;
}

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

const ProjectList = z.object({
  projects: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string(),
      workspaceRoot: z.string(),
      archivedAt: z.string().nullable().optional(),
      deletedAt: z.string().nullable().optional(),
      repositoryIdentity: z
        .object({
          canonicalKey: z.string().optional(),
          displayName: z.string().optional(),
          owner: z.string().optional(),
          name: z.string().optional(),
        })
        .nullable()
        .optional(),
    }),
  ),
  nextCursor: z.number().nullable().optional(),
});
type T3Project = z.infer<typeof ProjectList>["projects"][number];

const PROJECT_PAGES = 5;

function sameRepo(project: T3Project, repo: string): boolean {
  const identity = project.repositoryIdentity;
  if (!identity) return false;
  const wanted = repo.toLowerCase();
  if (identity.canonicalKey?.toLowerCase() === `github.com/${wanted}`) return true;
  return (
    identity.owner !== undefined &&
    identity.name !== undefined &&
    `${identity.owner}/${identity.name}`.toLowerCase() === wanted
  );
}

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

const Configured = z.object({ sequence: z.number() });

const ProjectRead = z.object({ defaultModelSelection: z.unknown().nullable().optional() });

const Capabilities = z.object({
  inheritedProviderInstanceId: z.string().nullable().optional(),
  inheritedModel: z.string().nullable().optional(),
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

type ModelSelection = { instanceId: string; model: string };

function bestModelOf(capabilities: z.infer<typeof Capabilities>): ModelSelection {
  const ready = capabilities.providers.filter(
    (provider) => provider.constraints.length === 0 && provider.models.length > 0,
  );
  const inherited = ready.find(
    (provider) => provider.providerInstanceId === capabilities.inheritedProviderInstanceId,
  );
  if (inherited && capabilities.inheritedModel) {
    return { instanceId: inherited.providerInstanceId, model: capabilities.inheritedModel };
  }
  const first = ready[0];
  if (!first) {
    throw new Error(
      "T3 Code has no provider ready to run a model, and the T3 Code project has no default model. Turn on a provider in T3 Code, or pick a model for the task.",
    );
  }
  return { instanceId: first.providerInstanceId, model: first.models[0]!.id };
}

export function createT3CodeWorker(options: T3CodeWorkerOptions): CodeWorker {
  const mcp = createMcpClient(options);
  const orchestrator = createOrchestrator(mcp);

  async function launchModel(input: WorkerStart): Promise<ModelSelection | undefined> {
    if (input.model) return modelSelectionOf(input.model);
    const project = await mcp.call("t3_project_read", { projectId: input.binding }, ProjectRead);
    if (project.defaultModelSelection) return undefined;
    return bestModelOf(await mcp.call("orchestrator_capabilities", {}, Capabilities));
  }

  async function launch(input: WorkerStart): Promise<{ ref: string; url?: string }> {
    const modelSelection = await launchModel(input);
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
        ...(modelSelection ? { modelSelection } : {}),
      },
      Launched,
    );
    return { ref: launched.threadId, ...(launched.link ? { url: launched.link } : {}) };
  }

  return {
    id: "t3code",
    label: "T3 Code",
    capabilities: { cancel: true, steer: true, idempotentStart: true },
    binding: {
      label: "T3 Code project",
      hint: "The project id T3 Code prints when you run `t3 project add <path>` on its machine (its t3_project_list tool lists existing ids). The project must be a checkout of this same repository.",
      placeholder: "c8bece40-da18-4c2a-b34f-fce5a5735b04",
      async suggest(repo) {
        const projects: T3Project[] = [];
        let cursor: number | null | undefined;
        for (let page = 0; page < PROJECT_PAGES; page += 1) {
          const listed = await mcp.call(
            "t3_project_list",
            { limit: 100, ...(cursor ? { cursor } : {}) },
            ProjectList,
          );
          projects.push(...listed.projects);
          cursor = listed.nextCursor;
          if (!cursor) break;
        }
        return projects
          .filter((p) => !p.archivedAt && !p.deletedAt)
          .map((p) => ({
            value: p.id,
            label: `${p.title} · ${p.repositoryIdentity?.displayName ?? p.workspaceRoot}`,
            matchesRepo: sameRepo(p, repo),
          }))
          .sort((a, b) => Number(b.matchesRepo) - Number(a.matchesRepo));
      },
    },

    problem() {
      const missing = [
        ...(options.url()?.trim() ? [] : ["the server URL"]),
        ...(options.token()?.trim() ? [] : ["a token"]),
      ];
      if (missing.length === 0) return undefined;
      return `T3 Code needs ${missing.join(" and ")}. Add ${missing.length === 2 ? "them" : "it"} in Settings, Projects, Outside workers.`;
    },

    async check() {
      try {
        await mcp.call("t3_project_list", { limit: 1 }, ProjectList);
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : String(error);
      }
    },

    async start(input) {
      const thread = options.orchestratorThread?.()?.trim();
      const sent = thread ? await orchestrator.start(thread, input) : undefined;
      if (sent && "ref" in sent) return sent;
      const launched = await launch(input);
      if (!sent) return launched;
      return {
        ...launched,
        notice: `The T3 Code orchestrator thread did not take this request (${sent.refused}), so it runs in its own T3 Code thread instead. Check the orchestrator thread id in Settings, Projects, Outside workers, T3 Code. Tell the owner.`,
      };
    },

    async send(ref, message, { key, steer }) {
      if (isOrchestratorRef(ref)) return orchestrator.send(ref, message, key);
      await mcp.call(
        "t3_thread_send",
        { threadId: ref, message, mode: steer ? "auto" : "queue", clientRequestId: key },
        Sent,
      );
    },

    async status(ref) {
      if (isOrchestratorRef(ref)) return orchestrator.status(ref);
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
      if (isOrchestratorRef(ref)) return orchestrator.result(ref);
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
      if (isOrchestratorRef(ref)) return orchestrator.cancel(ref);
      await mcp.call("t3_thread_interrupt", { threadId: ref, stop: true }, Interrupted);
    },

    async configure(ref, { model }) {
      if (isOrchestratorRef(ref)) return;
      await mcp.call(
        "t3_thread_configure",
        { threadId: ref, modelSelection: modelSelectionOf(model) },
        Configured,
      );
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
