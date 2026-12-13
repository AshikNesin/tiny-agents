import type { ThreadPullsView } from "../../../shared/api/pulls";

export type PullStage =
  | { kind: "none" }
  | { kind: "nothing" }
  | { kind: "create"; commits: number; uncommitted: number }
  | { kind: "open"; number: number; uncommitted: number; ready: boolean }
  | { kind: "merged"; number: number; url: string; title: string }
  | { kind: "landed" }
  | { kind: "local"; base: string };

const SETTLED = new Set(["success", "neutral", "skipped"]);

export function pullStage(view: ThreadPullsView): PullStage {
  if (!view.project) return { kind: "none" };
  const commits = view.ahead ?? 0;
  const uncommitted = view.uncommitted ?? 0;
  const pr = view.active;
  if (pr) {
    const snapshot = pr.snapshot;
    const ready =
      !pr.draft &&
      snapshot?.mergeable === "mergeable" &&
      snapshot.checks.every((check) => SETTLED.has(check.state));
    return { kind: "open", number: pr.number, uncommitted, ready };
  }
  if (uncommitted === 0 && view.landed === "github") return { kind: "landed" };
  if (uncommitted === 0 && view.landed === "local") {
    return { kind: "local", base: view.project.baseBranch };
  }
  if (commits > 0 || uncommitted > 0) return { kind: "create", commits, uncommitted };
  const last = view.earlier[0];
  if (last?.state === "merged") {
    return { kind: "merged", number: last.number, url: last.url, title: last.title };
  }
  return { kind: "nothing" };
}
