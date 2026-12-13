import { listRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { GitPullRequest } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Textarea } from "@groot/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import type { PullReviewView, ReviewVerdict } from "../../../shared/api/reviews";
import { useReviewActions } from "../../lib/code/reviews";
import { reviewPath } from "../../lib/code/projects";
import { errorMessage } from "../../lib/errors";
import { reviewsApi } from "../../lib/reviews-api";
import { reviewLine } from "../../lib/task-inbox";

const ROW = cn(listRowClass, "items-start");

const SENT: Record<Exclude<ReviewVerdict, "COMMENT">, string> = {
  APPROVE: "Approved on GitHub.",
  REQUEST_CHANGES: "Asked for changes on GitHub.",
};

export function TaskReviewRow({ review }: { review: PullReviewView }) {
  const { archive } = useReviewActions();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [summary, setSummary] = useState("");
  const decides = !review.reviewing && !review.mine;

  const send = async (event: Exclude<ReviewVerdict, "COMMENT">, body?: string) => {
    setBusy(true);
    try {
      const { url } = await reviewsApi.submit({
        params: { review: review.id },
        body: { event, ...(body ? { body } : {}) },
      });
      setAsking(false);
      setSummary("");
      toast.success(SENT[event], {
        action: { label: "View", onClick: () => window.open(url, "_blank", "noreferrer") },
      });
      await archive(review);
    } catch (error) {
      toast.error(errorMessage(error, "Could not send the review."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={ROW}>
      <Link to={reviewPath(review.id)} className="flex min-w-0 flex-1 items-start gap-3">
        <GitPullRequest className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-6 [overflow-wrap:anywhere]">{review.title}</span>
          <span className="text-muted-foreground block truncate text-xs">{reviewLine(review)}</span>
        </span>
      </Link>
      {decides ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={`Request changes on "${review.title}"`}
            onClick={() => setAsking(true)}
          >
            Request changes
          </Button>
          <Button
            size="sm"
            disabled={busy}
            aria-label={`Approve "${review.title}"`}
            onClick={() => void send("APPROVE")}
          >
            Approve
          </Button>
        </span>
      ) : (
        <span className="text-muted-foreground mt-1 shrink-0 text-xs">Review</span>
      )}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request changes</DialogTitle>
            <DialogDescription>
              Say what {review.author} should change in {review.repo}#{review.number}.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            rows={4}
            aria-label="What to change"
          />
          <DialogFooter>
            <Button
              disabled={busy || !summary.trim()}
              onClick={() => void send("REQUEST_CHANGES", summary.trim())}
            >
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}
