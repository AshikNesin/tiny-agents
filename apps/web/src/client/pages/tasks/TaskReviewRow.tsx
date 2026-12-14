import { Link } from "react-router-dom";
import type { PullReviewView } from "../../../shared/api/reviews";
import type { TaskState } from "../../../shared/task-state";
import { reviewPath } from "../../lib/code/projects";
import { reviewLine } from "../../lib/task-inbox";
import { ReviewVerdictButtons, decidesOn } from "./ReviewVerdict";
import { ROW, StateDot } from "./task-ui";

export function TaskReviewRow({ review, state }: { review: PullReviewView; state: TaskState }) {
  return (
    <li className={ROW}>
      <Link to={reviewPath(review.id)} className="flex min-w-0 flex-1 items-center gap-3">
        <StateDot state={state} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{review.title}</span>
          <span className="text-muted-foreground block truncate text-xs">{reviewLine(review)}</span>
        </span>
      </Link>
      {decidesOn(review) ? (
        <ReviewVerdictButtons review={review} />
      ) : (
        <span className="text-muted-foreground/70 shrink-0 text-xs">Review</span>
      )}
    </li>
  );
}
