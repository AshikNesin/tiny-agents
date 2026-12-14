import { ChevronRight } from "lucide-react";
import { Button, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import type { FindingView, PullReviewView } from "../../../shared/api/reviews";

const SEVERITY: Record<FindingView["severity"], string> = {
  bug: "bg-destructive/10 text-destructive",
  test: "bg-warning/15 text-warning",
  nit: "bg-muted text-muted-foreground",
  question: "bg-info/15 text-info",
};

const fileName = (path: string) => path.split("/").at(-1) ?? path;

function openFindings(review: PullReviewView): FindingView[] {
  return review.findings.filter((finding) => finding.state === "open");
}

export function ReviewFindings({
  review,
  focused,
  busy,
  onFocus,
  onRun,
  onAdd,
  onDismiss,
}: {
  review: PullReviewView;
  focused: string | null;
  busy: boolean;
  onFocus(id: string): void;
  onRun(): void;
  onAdd(finding: FindingView): void;
  onDismiss(finding: FindingView): void;
}) {
  const open = openFindings(review);
  const settled = review.findings.filter((finding) => finding.state !== "open");
  return (
    <section aria-label="Agent review" className="space-y-6 text-sm" data-testid="code-findings">
      <div className="flex min-h-7 items-center gap-3">
        {review.reviewing ? (
          <p className="shimmer-text min-w-0 flex-1" role="status">
            The agent is reading the change. Its findings will show here.
          </p>
        ) : (
          <>
            <p className="text-muted-foreground min-w-0 flex-1">
              {review.brief === null
                ? "No agent has read this change yet."
                : open.length === 0
                  ? "No open findings"
                  : `${open.length} open ${open.length === 1 ? "finding" : "findings"}`}
            </p>
            <Button
              size="sm"
              variant={review.brief === null ? "default" : "outline"}
              onClick={onRun}
              disabled={busy}
              data-testid="code-agent-review"
            >
              {review.brief === null ? "Review with the agent" : "Review again"}
            </Button>
          </>
        )}
      </div>
      {review.brief && (
        <div className="space-y-1.5">
          <h2 className="text-muted-foreground text-xs font-medium">Brief</h2>
          <p className="text-[15px] leading-relaxed" data-testid="code-review-brief">
            {review.brief}
          </p>
        </div>
      )}
      {review.findings.length > 0 && (
        <div className="space-y-1.5">
          <h2 className="text-muted-foreground text-xs font-medium">Findings</h2>
          <ul className="divide-border divide-y">
            {open.map((finding) => {
              const active = finding.id === focused;
              return (
                <li
                  key={finding.id}
                  aria-current={active ? "true" : undefined}
                  data-testid="code-finding"
                >
                  <button
                    type="button"
                    aria-expanded={active}
                    className="hover:bg-muted/60 -mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    onClick={() => onFocus(finding.id)}
                  >
                    <span
                      className={cn(
                        "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium",
                        SEVERITY[finding.severity],
                      )}
                    >
                      {finding.severity}
                    </span>
                    <span className="min-w-0 flex-1">{finding.title}</span>
                    <span className={cn("text-muted-foreground shrink-0 text-xs", monoClass)}>
                      {fileName(finding.path)}:{finding.line}
                    </span>
                    <ChevronRight
                      className={cn(
                        "text-muted-foreground size-3.5 shrink-0 transition-transform",
                        active && "rotate-90",
                      )}
                      aria-hidden
                    />
                  </button>
                  {active && (
                    <div className="space-y-3 pt-1 pb-4">
                      <p className="text-muted-foreground">{finding.body}</p>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => onAdd(finding)} disabled={busy}>
                          Add to my review
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onDismiss(finding)}
                          disabled={busy}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
            {settled.map((finding) => (
              <li
                key={finding.id}
                className="text-muted-foreground flex min-h-11 items-center gap-3 py-2.5"
              >
                <span className="min-w-0 flex-1 truncate line-through">{finding.title}</span>
                <span className="shrink-0 text-xs">
                  {finding.state === "added" ? "In your review" : "Dismissed"}
                </span>
              </li>
            ))}
          </ul>
          {open.length > 0 && (
            <p className="text-muted-foreground pt-2 text-xs">
              Findings you add go out with your Approve or Request changes.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
