import type { MergeMethod, PullSnapshot } from "@tiny-agents/github";
import type { AutofixStatus } from "../machines/autofix";
import type { AutofixPassStatus } from "../machines/autofix-pass";
import type { ProjectView } from "./code";
import { endpoint } from "./endpoint";

export type { MergeMethod };

interface PassView {
  id: string;
  trigger: string;
  status: AutofixPassStatus;
  outcome: string | null;
  detail: string | null;
  items: Array<{ id: string; title: string }>;
  pushedSha: string | null;
  costUsd: number | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface PullView {
  id: string;
  number: number;
  url: string;
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  headRef: string;
  baseRef: string;
  syncedAt: string | null;
  autofix: boolean;
  loop: { status: AutofixStatus; reason: string | null };
  yolo: { method: MergeMethod; waiting: string | null } | null;
  snapshot: PullSnapshot | null;
  stalled: string[];
  ignored: string[];
  passes: PassView[];
}

export interface CheckLogView {
  name: string;
  url: string | null;
  summary: string | null;
  lines: string[];
  highlight: number[];
  running: CheckStepView[] | null;
}

export interface CheckStepView {
  number: number;
  name: string;
  state: "queued" | "running" | "success" | "failure" | "skipped";
}

export interface ThreadPullsView {
  project: ProjectView | null;
  branch: string | null;
  active: PullView | null;
  earlier: Array<{ number: number; url: string; title: string; state: PullView["state"] }>;
  ahead: number | null;
  uncommitted: number | null;
  landed: "github" | "local" | null;
}

export interface PublishBody {
  title?: string;
  body?: string;
  commit?: boolean;
}

export interface WorkflowStarted {
  started: boolean;
  reason?: string;
  view: ThreadPullsView;
}

export const pullEndpoints = {
  pulls: endpoint<ThreadPullsView, undefined, { fresh?: "false" }>()("get", "/code/threads/:id/pr"),
  checkLog: endpoint<CheckLogView>()("get", "/code/threads/:id/pr/checks/:job/log"),
  publish: endpoint<ThreadPullsView, PublishBody>()("post", "/code/threads/:id/publish"),
  pushBase: endpoint<ThreadPullsView>()("post", "/code/threads/:id/push-base"),
  link: endpoint<ThreadPullsView, { number: number }>()("post", "/code/threads/:id/pr/link"),
  unlink: endpoint<ThreadPullsView>()("post", "/code/threads/:id/pr/unlink"),
  autofix: endpoint<ThreadPullsView, { enabled: boolean }>()(
    "post",
    "/code/threads/:id/pr/autofix",
  ),
  runWorkflow: endpoint<WorkflowStarted>()("post", "/code/threads/:id/workflows/:name"),
  editPull: endpoint<ThreadPullsView, { title?: string; body?: string }>()(
    "patch",
    "/code/threads/:id/pr",
  ),
  merge: endpoint<ThreadPullsView, { method?: MergeMethod }>()(
    "post",
    "/code/threads/:id/pr/merge",
  ),
  yoloMerge: endpoint<ThreadPullsView, { method: MergeMethod }>()(
    "post",
    "/code/threads/:id/pr/yolo",
  ),
  callOffYoloMerge: endpoint<ThreadPullsView>()("delete", "/code/threads/:id/pr/yolo"),
  setDraft: endpoint<ThreadPullsView, { draft: boolean }>()("post", "/code/threads/:id/pr/draft"),
};
