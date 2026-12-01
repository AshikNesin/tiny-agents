import { Boom } from "@groot/core/errors";
import { reviewIdOfKey, reviewWorktree } from "../reviews/reviews.service";
import { checkpointRange } from "./code.checkpoints";
import { threadWorktree } from "./code.projects";

export async function reviewRange(threadId: string, scope = "base") {
  const reviewId = reviewIdOfKey(threadId);
  if (reviewId) {
    const review = await reviewWorktree(reviewId);
    const at = { ws: review.ws, worktree: review.worktree, viewable: true };
    if (scope === "base") return { ...at, from: `merge-base:${review.row.baseRef}` };
    if (scope === "mine") return { ...at, from: review.row.headSha };
    if (scope !== "review") throw Boom.badRequest("A pull request review has no such scope.");
    if (!review.row.reviewedSha) {
      throw Boom.badRequest("You have not reviewed this pull request yet.");
    }
    return { ...at, from: review.row.reviewedSha };
  }
  if (scope === "review" || scope === "mine") {
    throw Boom.badRequest("Only a pull request review has this view.");
  }
  if (scope !== "base") {
    const { from, to, worktree, ws } = await checkpointRange(threadId, scope);
    return { ws, worktree, from: from.sha, to: to.sha, viewable: false };
  }
  const { project, worktree, ws } = await threadWorktree(threadId);
  return { ws, worktree, from: `merge-base:${project.baseBranch}`, viewable: true };
}
