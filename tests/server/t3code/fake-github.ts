import type { PullFacts } from "../../../apps/web/src/shared/api/handoff-result";
import {
  GitHubUnreadable,
  type PullReader,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.verify";

export function fakeGitHub() {
  const pulls = new Map<string, PullFacts | Error>();
  const reads: string[] = [];
  const reader: PullReader = {
    async read(url) {
      reads.push(url);
      const pull = pulls.get(url);
      if (pull === undefined) throw new GitHubUnreadable(`gh knows no pull request ${url}`);
      if (pull instanceof Error) throw pull;
      return pull;
    },
  };
  return {
    reader,
    reads,
    set(url: string, facts: Partial<Omit<PullFacts, "url">> = {}) {
      pulls.set(url, {
        url,
        state: "merged",
        headSha: "4f2a9c1e5d7b",
        ci: "green",
        autoMerge: false,
        ...facts,
      });
    },
    fail(url: string, reason: string) {
      pulls.set(url, new GitHubUnreadable(reason));
    },
  };
}

export type FakeGitHub = ReturnType<typeof fakeGitHub>;
