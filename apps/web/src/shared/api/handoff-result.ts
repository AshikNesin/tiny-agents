export type HandoffWorker = "t3" | "sandbox";

export type HandoffPullState = "open" | "draft" | "merged" | "closed";

export interface HandoffThread {
  link: string;
  threadId: string;
}

export interface PullClaim {
  url: string;
  merged: boolean;
}

export interface CheckClaim {
  command: string;
  passed: boolean;
}

export interface WorkerReport {
  status: "done" | "failed" | "needs_user";
  summary: string;
  question?: string;
  threads: HandoffThread[];
  pullRequests: PullClaim[];
  checks: CheckClaim[];
}

export type PullCi = "green" | "red" | "pending" | "none";

export interface PullFacts {
  url: string;
  state: HandoffPullState;
  headSha: string;
  ci: PullCi;
  autoMerge: boolean;
}

export type HandoffVerification =
  | { state: "checking"; checkedAt: number; pulls: PullFacts[] }
  | { state: "checked"; checkedAt: number; pulls: PullFacts[] }
  | { state: "unchecked"; checkedAt: number; reason: string };
