import type { ReviewTerminal } from "./code";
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

export interface PullThreadView {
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

export interface InboxPullView {
  section: "needs" | "updated" | "waiting" | "mine";
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  draft: boolean;
  updatedAt: string;
  decision: "approved" | "changes_requested" | "review_required" | null;
  lastReviewAt: string | null;
  projectId: string | null;
  reviewId: string | null;
}

export interface ReviewInboxSettings {
  repos: "all" | "projects";
  direct: boolean;
  drafts: boolean;
  bots: boolean;
  mute: string[];
  limit: number;
}

export interface InboxQuery {
  days?: number;
  repo?: string;
  drafts?: "hide";
}

export type ReviewVerdict = "COMMENT" | "APPROVE" | "REQUEST_CHANGES";

export interface AskReviewBody {
  message: string;
  model?: string;
}

export interface SubmitReviewBody {
  event: ReviewVerdict;
  body?: string;
}

export interface PushedReview {
  sha: string;
  branch: string;
}

export interface SuggestedChanges {
  added: number;
  skipped: number;
}

export type FindingDecision = { action: "add"; body?: string } | { action: "dismiss" };

export const reviewEndpoints = {
  list: endpoint<PullReviewView[]>()("get", "/code/reviews"),
  open: endpoint<PullReviewView, { pr: string }>()("post", "/code/reviews"),
  inbox: endpoint<InboxPullView[], undefined, InboxQuery>()("get", "/code/reviews/inbox"),
  settings: endpoint<ReviewInboxSettings>()("get", "/code/reviews/settings"),
  saveSettings: endpoint<ReviewInboxSettings, Partial<ReviewInboxSettings>>()(
    "put",
    "/code/reviews/settings",
  ),
  get: endpoint<PullReviewView>()("get", "/code/reviews/:review"),
  ask: endpoint<{ threadId: string }, AskReviewBody>()("post", "/code/reviews/:review/ask"),
  agentReview: endpoint<{ threadId: string }>()("post", "/code/reviews/:review/agent-review"),
  decideFinding: endpoint<FindingView[], FindingDecision>()(
    "post",
    "/code/reviews/:review/findings/:finding",
  ),
  toThread: endpoint<{ threadId: string; sent: number }>()(
    "post",
    "/code/reviews/:review/comments/to-thread",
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
  push: endpoint<PushedReview, { message: string }>()("post", "/code/reviews/:review/push"),
  discard: endpoint<{ discarded: true }>()("post", "/code/reviews/:review/discard"),
  suggest: endpoint<SuggestedChanges>()("post", "/code/reviews/:review/suggestions"),
  terminal: endpoint<ReviewTerminal>()("post", "/code/reviews/:review/terminal"),
  archive: endpoint<{ archived: true }>()("post", "/code/reviews/:review/archive"),
};
