import type { Jsonified } from "../json";
import type { HandoffStatus } from "../machines/handoff";
import { endpoint, page } from "./endpoint";

export interface HandoffThread {
  link: string;
  threadId: string;
}

export type HandoffPullState = "open" | "draft" | "merged" | "closed";

export interface HandoffPullRequest {
  url: string;
  state: HandoffPullState;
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
  bot: { id: string; name: string };
  conversationId: string | null;
  inTask: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type CodeHandoff = Jsonified<CodeHandoffData>;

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
};

export const t3codeSignInCallback = page("/t3code/oauth/callback");
