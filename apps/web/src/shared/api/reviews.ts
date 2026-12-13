import { endpoint } from "./endpoint";

export interface PullReviewView {
  id: string;
  key: string;
  projectId: string;
  repo: string;
  number: number;
  url: string;
  title: string;
  author: string;
  headRef: string;
  baseRef: string;
  headSha: string;
  fromFork: boolean;
  mine: boolean;
  reviewedSha: string | null;
  threadId: string | null;
  codingThreadId: string | null;
  worktreeThreadId: string | null;
  assistant: { instanceId: string; model: string | null } | null;
  archived: boolean;
  updatedAt: string;
  brief: string | null;
  reviewing: boolean;
  findings: FindingView[];
}

export interface FindingView {
  id: string;
  severity: "bug" | "test" | "nit" | "question";
  title: string;
  body: string;
  path: string;
  line: number;
  state: "open" | "added" | "dismissed";
}

interface PullThreadView {
  id: string;
  path: string;
  side: "old" | "new";
  line: number | null;
  startLine: number | null;
  resolved: boolean;
  outdated: boolean;
  comments: Array<{ id: string; author: string; bot: boolean; body: string; createdAt: string }>;
}

export interface PullThreadsView {
  headSha: string;
  threads: PullThreadView[];
}

export type ReviewVerdict = "COMMENT" | "APPROVE" | "REQUEST_CHANGES";

export interface SubmitReviewBody {
  event: ReviewVerdict;
  body?: string;
}

export type FindingDecision = { action: "add"; body?: string } | { action: "dismiss" };

export const reviewEndpoints = {
  list: endpoint<PullReviewView[]>()("get", "/code/reviews"),
  open: endpoint<PullReviewView, { pr: string }>()("post", "/code/reviews"),
  get: endpoint<PullReviewView>()("get", "/code/reviews/:review"),
  agentReview: endpoint<{ threadId: string }>()("post", "/code/reviews/:review/agent-review"),
  decideFinding: endpoint<FindingView[], FindingDecision>()(
    "post",
    "/code/reviews/:review/findings/:finding",
  ),
  submit: endpoint<{ url: string; comments: number }, SubmitReviewBody>()(
    "post",
    "/code/reviews/:review/submit",
  ),
  threads: endpoint<PullThreadsView>()("get", "/code/reviews/:review/threads"),
  reply: endpoint<{ replied: true }, { body: string }>()(
    "post",
    "/code/reviews/:review/threads/:thread/reply",
  ),
  resolve: endpoint<{ resolved: true }>()("post", "/code/reviews/:review/threads/:thread/resolve"),
  archive: endpoint<{ archived: true }>()("post", "/code/reviews/:review/archive"),
};
