import type {
  CodeHandoff,
  HandoffPullRequest,
} from "../../../apps/web/src/core-plugins/t3code/contract";

export function pull(url: string, overrides: Partial<HandoffPullRequest> = {}): HandoffPullRequest {
  return {
    url,
    state: "unchecked",
    ci: null,
    headSha: null,
    autoMerge: false,
    claimedMerged: false,
    ...overrides,
  };
}

export function handoff(id: string, overrides: Partial<CodeHandoff> = {}): CodeHandoff {
  return {
    id,
    title: id,
    repo: "acme/site",
    status: "running",
    summary: null,
    question: null,
    threads: [],
    pullRequests: [],
    checks: [],
    github: null,
    worker: "t3",
    workerNote: null,
    bot: { id: "b1", name: "Travel" },
    conversationId: null,
    inTask: false,
    dismissed: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}
