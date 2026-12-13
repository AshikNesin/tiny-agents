import {
  GitHubError,
  type Check,
  type GitHubClient,
  type JobStep,
  type PullSnapshot,
  type InboxFilter,
  type InboxPull,
  type Review,
  type ReviewThread,
} from "../../../../packages/github/src/index";
import type { LocalExec } from "./local-exec";
import { sh } from "./local-exec";

interface FakePull {
  number: number;
  author?: string;
  head: string;
  base: string;
  title: string;
  body: string;
  draft: boolean;
  state: PullSnapshot["state"];
  mergeable: PullSnapshot["mergeable"];
  checks: Check[];
  reviews: Review[];
  threads: ReviewThread[];
  fromFork: boolean;
  maintainerCanModify?: boolean;
  inMergeQueue: boolean;
  mergeMethods?: PullSnapshot["mergeMethods"];
  queueRemovals: Array<{ id: string; at: string; reason: string }>;
}

export interface FakeGitHub extends GitHubClient {
  pulls: FakePull[];
  replies: Array<{ threadId: string; body: string }>;
  resolved: string[];
  comments: Array<{ number: number; body: string }>;
  inbox: InboxPull[];
  issues: Map<number, { title: string; body: string; author: string }>;
  inboxFilter: InboxFilter | undefined;
  submitted: Array<{ number: number } & Parameters<GitHubClient["submitReview"]>[2]>;
  merged: Array<{ number: number; method: string }>;
  logs: Map<number, string>;
  running: Map<number, JobStep[]>;
  autoMergeCalls: Array<{
    pullId: string;
    action: "enable" | "disable" | "ready" | "draft";
    method?: string;
  }>;
  pull(number: number): FakePull;
}

export function fakeGitHub(local: LocalExec, bare: string, login = "ashik"): FakeGitHub {
  let nextComment = 1000;
  const headOf = async (branch: string) =>
    sh(local, `git -C ${bare} rev-parse refs/heads/${branch} 2>/dev/null || echo missing`);
  const gh: FakeGitHub = {
    transport: "https",
    pulls: [],
    replies: [],
    resolved: [],
    comments: [],
    submitted: [],
    inbox: [],
    issues: new Map(),
    inboxFilter: undefined,
    merged: [],
    logs: new Map(),
    running: new Map(),
    autoMergeCalls: [],
    pull(number) {
      const found = gh.pulls.find((p) => p.number === number);
      if (!found) throw new Error(`no PR ${number}`);
      return found;
    },
    async viewer() {
      return { login };
    },
    async repository() {
      return { defaultBranch: "main", private: true };
    },
    async branchHead(_repo, branch) {
      const head = await sh(
        local,
        `git -C ${bare} rev-parse --verify --quiet refs/heads/${branch} || true`,
      );
      return head || undefined;
    },
    async compare(_repo, base, head) {
      const log = await sh(local, `git -C ${bare} log --format=%H%x09%s ${base}..${head}`);
      const commits = log
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [sha = "", subject = ""] = line.split("\t");
          return { sha, subject };
        })
        .reverse();
      const names = await sh(local, `git -C ${bare} diff --name-only ${base}...${head}`);
      return {
        ahead: commits.length,
        commits,
        files: names.split("\n").filter(Boolean).length,
        additions: 0,
        deletions: 0,
      };
    },
    async openPullForBranch(_repo, branch) {
      const found = gh.pulls.find((p) => p.head === branch && p.state === "open");
      return found
        ? { number: found.number, url: `https://github.com/acme/web/pull/${found.number}` }
        : undefined;
    },
    async createPull(_repo, input) {
      const number = gh.pulls.length + 1;
      gh.pulls.push({
        number,
        ...input,
        state: "open",
        mergeable: "mergeable",
        checks: [],
        reviews: [],
        threads: [],
        fromFork: false,
        inMergeQueue: false,
        queueRemovals: [],
      });
      return { number, url: `https://github.com/acme/web/pull/${number}` };
    },
    async snapshot(_repo, number) {
      const pr = gh.pull(number);
      return {
        id: `PR_${number}`,
        number,
        url: `https://github.com/acme/web/pull/${number}`,
        title: pr.title,
        body: pr.body,
        state: pr.state,
        draft: pr.draft,
        headRef: pr.head,
        headSha: pr.fromFork
          ? await sh(local, `git -C ${bare} rev-parse refs/pull/${number}/head`)
          : await headOf(pr.head),
        baseRef: pr.base,
        fromFork: pr.fromFork,
        headRepo: pr.fromFork
          ? { owner: pr.author ?? login, name: "web" }
          : { owner: "acme", name: "web" },
        maintainerCanModify: pr.maintainerCanModify ?? false,
        mergeable: pr.mergeable,
        mergeMethods: pr.mergeMethods ?? ["squash", "merge"],
        author: pr.author ?? login,
        inMergeQueue: pr.inMergeQueue,
        queueRemovals: pr.queueRemovals,
        checks: pr.checks,
        reviews: pr.reviews,
        threads: pr.threads,
        comments: [],
      };
    },
    async job(_repo, jobId) {
      const steps = gh.running.get(jobId);
      return { completed: !steps, steps: steps ?? [] };
    },
    async jobLogTail(_repo, jobId, maxChars) {
      if (gh.running.has(jobId)) throw new GitHubError("Not Found", 404);
      return (gh.logs.get(jobId) ?? "FAIL src/a.test.ts\nExpected 1, received 2").slice(-maxChars);
    },
    async replyToThread(threadId, body) {
      gh.replies.push({ threadId, body });
      return { databaseId: (nextComment += 1) };
    },
    async resolveThread(threadId) {
      gh.resolved.push(threadId);
    },
    async issue(_repo, number) {
      const found = gh.issues.get(number);
      if (!found) throw new GitHubError(`Issue #${number} not found`, 404);
      return found;
    },
    async comment(_repo, number, body) {
      gh.comments.push({ number, body });
      return { databaseId: (nextComment += 1) };
    },
    async reviewInbox(filter) {
      gh.inboxFilter = filter;
      return gh.inbox;
    },
    async submitReview(_repo, number, review) {
      gh.submitted.push({ number, ...review });
      return {
        url: `https://github.com/acme/web/pull/${number}#pullrequestreview-${gh.submitted.length}`,
      };
    },
    async markReady(pullId) {
      gh.autoMergeCalls.push({ pullId, action: "ready" });
      gh.pull(Number(pullId.replace("PR_", ""))).draft = false;
    },
    async convertToDraft(pullId) {
      gh.autoMergeCalls.push({ pullId, action: "draft" });
      gh.pull(Number(pullId.replace("PR_", ""))).draft = true;
    },
    async updatePull(_repo, number, change) {
      const pr = gh.pull(number);
      if (change.title !== undefined) pr.title = change.title;
      if (change.body !== undefined) pr.body = change.body;
    },
    async merge(_repo, number, method) {
      gh.merged.push({ number, method });
      gh.pull(number).state = "merged";
    },
  };
  return gh;
}
