import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ExternalLink, GitPullRequest } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { NavButton } from "../../components/shell/NavButton";
import { usePullReview } from "../../lib/code/reviews";
import { ReviewFindings } from "../code/ReviewFindings";
import { ReviewVerdictButtons, decidesOn } from "./ReviewVerdict";

function Frame({
  title,
  context,
  actions,
  children,
}: {
  title: string;
  context?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
        <NavButton />
        <h1 className="min-w-0 truncate text-sm font-medium">{title}</h1>
        {context}
        <span className="flex-1" />
        {actions}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 pt-6 pb-16 sm:px-6">{children}</div>
      </div>
    </div>
  );
}

export function ReviewTask() {
  const { reviewId = "" } = useParams();
  const navigate = useNavigate();
  const { review, error, deciding, runAgentReview, decide } = usePullReview(reviewId);
  const [focused, setFocused] = useState<string | null>(null);

  if (!review) {
    return (
      <Frame title="Review">
        {error ? (
          <ErrorState
            title="This review is gone"
            description={error}
            action={
              <Button variant="outline" size="sm" render={<Link to="/tasks" />}>
                Back to Home
              </Button>
            }
          />
        ) : (
          <EmptyState icon={GitPullRequest} title="Opening the review" />
        )}
      </Frame>
    );
  }

  return (
    <Frame
      title={review.title}
      context={
        <span className="text-muted-foreground shrink-0 text-xs max-sm:hidden">
          {review.repo}#{review.number} by {review.author}
        </span>
      }
      actions={
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            render={
              <a
                href={review.url}
                target="_blank"
                rel="noreferrer"
                aria-label="Open on GitHub"
                title="Open on GitHub"
              />
            }
          >
            <ExternalLink />
          </Button>
          {decidesOn(review) && (
            <ReviewVerdictButtons review={review} onSent={() => navigate("/tasks")} />
          )}
        </>
      }
    >
      <ReviewFindings
        review={review}
        focused={focused}
        busy={deciding}
        onFocus={(id) => setFocused((current) => (current === id ? null : id))}
        onRun={runAgentReview}
        onAdd={(finding) => decide(finding, "add")}
        onDismiss={(finding) => decide(finding, "dismiss")}
      />
    </Frame>
  );
}
