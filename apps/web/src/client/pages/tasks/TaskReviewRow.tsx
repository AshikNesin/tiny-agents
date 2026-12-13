import { listRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { Link } from "react-router-dom";
import { GitPullRequest } from "lucide-react";
import type { PullReviewView } from "../../../shared/api/reviews";
import { reviewPath } from "../../lib/code/projects";
import { reviewLine } from "../../lib/task-inbox";
import { ReviewVerdictButtons, decidesOn } from "./ReviewVerdict";

const ROW = cn(listRowClass, "items-start");

export function TaskReviewRow({ review }: { review: PullReviewView }) {
  return (
    <li className={ROW}>
      <Link to={reviewPath(review.id)} className="flex min-w-0 flex-1 items-start gap-3">
        <GitPullRequest className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-6 [overflow-wrap:anywhere]">{review.title}</span>
          <span className="text-muted-foreground block truncate text-xs">{reviewLine(review)}</span>
        </span>
      </Link>
      {decidesOn(review) ? (
        <ReviewVerdictButtons review={review} />
      ) : (
        <span className="text-muted-foreground mt-1 shrink-0 text-xs">Review</span>
      )}
    </li>
  );
}
