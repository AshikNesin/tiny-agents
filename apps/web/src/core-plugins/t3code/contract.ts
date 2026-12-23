import type { Jsonified } from "../../shared/json";
import type { HandoffStatus } from "../../shared/machines/handoff";
import { endpoint, page } from "../../shared/api/endpoint";
import type {
  CheckClaim,
  HandoffPullState,
  HandoffThread,
  HandoffVerification,
  HandoffWorker,
  PullCi,
} from "../../shared/api/handoff-result";

export interface HandoffPullRequest {
  url: string;
  state: HandoffPullState | "unchecked";
  ci: PullCi | null;
  headSha: string | null;
  autoMerge: boolean;
  claimedMerged: boolean;
}

interface HandoffGithub {
  state: HandoffVerification["state"];
  checkedAt: number;
  reason: string | null;
}

export interface CodeHandoffData {
  id: string;
  title: string;
  repo: string | null;
  status: HandoffStatus;
  summary: string | null;
  question: string | null;
  threads: HandoffThread[];
  pullRequests: HandoffPullRequest[];
  checks: CheckClaim[];
  github: HandoffGithub | null;
  worker: HandoffWorker;
  workerNote: string | null;
  bot: { id: string; name: string };
  conversationId: string | null;
  inTask: boolean;
  dismissed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CodeHandoff = Jsonified<CodeHandoffData>;

export function asksOwner(handoff: Pick<CodeHandoffData, "status" | "dismissed">): boolean {
  return handoff.status === "needs_user" && !handoff.dismissed;
}

export type T3CodeProblem = "not_set_up" | "no_orchestrator" | "sign_in" | "unreachable";

export interface T3CodeStatusData {
  ready: boolean;
  problem: T3CodeProblem | null;
  detail: string | null;
  signedIn: boolean;
  tokenExpiresAt: Date | null;
  renews: boolean;
  checkedAt: Date | null;
  baseUrl: string | null;
}

export type T3CodeStatus = Jsonified<T3CodeStatusData>;

export interface HandoffReplyBody {
  text: string;
}

export const t3codeEndpoints = {
  status: endpoint<T3CodeStatus>()("get", "/t3code"),
  check: endpoint<T3CodeStatus>()("post", "/t3code/check"),
  signIn: endpoint<{ authorizationUrl: string }>()("post", "/t3code/sign-in"),
  handoffs: endpoint<CodeHandoff[]>()("get", "/t3code/handoffs"),
  handoff: endpoint<CodeHandoff>()("get", "/t3code/handoffs/:id"),
  reply: endpoint<CodeHandoff, HandoffReplyBody>()("post", "/t3code/handoffs/:id/reply"),
  stop: endpoint<CodeHandoff>()("post", "/t3code/handoffs/:id/stop"),
  dismiss: endpoint<CodeHandoff>()("post", "/t3code/handoffs/:id/dismiss"),
};

export const t3codeSignInCallback = page("/t3code/oauth/callback");
