import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Check, ExternalLink } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { usePullReview } from "../../lib/code/reviews";
import { ReviewFindings } from "../code/ReviewFindings";
import { ReviewVerdictButtons, decidesOn } from "./ReviewVerdict";
import { BackHeader } from "./BackHeader";

export function ReviewTask() {
  const { reviewId = "" } = useParams();
  const navigate = useNavigate();
  const { review, error, deciding, runAgentReview, decide } = usePullReview(reviewId);
  const [focused, setFocused] = useState<string | null>(null);

  if (!review) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        {error ? (
          <EmptyState
            icon={Check}
            title="This review is gone"
            description={error}
            action={
              <Button variant="outline" render={<Link to="/tasks" />}>
                Back to Home
              </Button>
            }
          />
        ) : (
          <p className="text-muted-foreground text-sm">Loading…</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <BackHeader
        actions={
          decidesOn(review) && (
            <ReviewVerdictButtons review={review} onSent={() => navigate("/tasks")} />
          )
        }
      >
        <h1 className="truncate text-sm font-medium">{review.title}</h1>
        <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
          <span>
            {review.repo}#{review.number} by {review.author}
          </span>
          <a
            href={review.url}
            target="_blank"
            rel="noreferrer"
            className="hover:text-foreground inline-flex items-center gap-1 underline"
          >
            Open on GitHub <ExternalLink className="size-3" aria-hidden />
          </a>
        </p>
      </BackHeader>
      <div className="mx-auto w-full max-w-3xl min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <ReviewFindings
          review={review}
          focused={focused}
          busy={deciding}
          onFocus={(id) => setFocused((current) => (current === id ? null : id))}
          onRun={runAgentReview}
          onAdd={(finding) => decide(finding, "add")}
          onDismiss={(finding) => decide(finding, "dismiss")}
        />
      </div>
    </div>
  );
}
