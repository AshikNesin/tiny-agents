import { useState } from "react";
import { toast } from "sonner";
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
import { errorMessage } from "../../lib/errors";
import { reviewsApi } from "../../lib/reviews-api";

type Verdict = Exclude<ReviewVerdict, "COMMENT">;

const SENT: Record<Verdict, string> = {
  APPROVE: "Approved on GitHub.",
  REQUEST_CHANGES: "Asked for changes on GitHub.",
};

export const decidesOn = (review: PullReviewView) => !review.reviewing && !review.mine;

export function ReviewVerdictButtons({
  review,
  onSent,
}: {
  review: PullReviewView;
  onSent?: () => void;
}) {
  const { archive } = useReviewActions();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [summary, setSummary] = useState("");

  const send = async (event: Verdict, body?: string) => {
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
      onSent?.();
    } catch (error) {
      toast.error(errorMessage(error, "Could not send the review."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <Button
        size="sm"
        variant="outline"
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
              Request changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
