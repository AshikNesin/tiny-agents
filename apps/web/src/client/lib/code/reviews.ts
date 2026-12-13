import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "../errors";
import { reviewsApi } from "../reviews-api";
import { useResource } from "../../queries/resource";
import { githubCommentsKey, useCommentStore } from "./comments";
import { codeKeys } from "./keys";
import type { FindingView, PullReviewView } from "../../../shared/api/reviews";

const REVIEWING_POLL_MS = 3000;

export function useReviewActions() {
  const client = useQueryClient();

  const open = useCallback(
    async (pr: string) => {
      const review = await reviewsApi.open({ body: { pr } });
      client.setQueryData(codeKeys.reviewDetail(review.id), review);
      void client.invalidateQueries({ queryKey: codeKeys.reviews() });
      return review;
    },
    [client],
  );

  const archive = useCallback(
    async (review: Pick<PullReviewView, "id">) => {
      await client.cancelQueries({ queryKey: codeKeys.reviews() });
      client.setQueryData<PullReviewView[]>(codeKeys.reviews(), (list) =>
        list?.filter((r) => r.id !== review.id),
      );
      try {
        await reviewsApi.archive({ params: { review: review.id } });
        return true;
      } catch (error) {
        toast.error(errorMessage(error, "Could not close the review."));
        void client.invalidateQueries({ queryKey: codeKeys.reviews() });
        return false;
      }
    },
    [client],
  );

  return { open, archive };
}

export function usePullReview(reviewId: string) {
  const client = useQueryClient();
  const loaded = useResource(
    codeKeys.reviewDetail(reviewId),
    () => reviewsApi.get({ params: { review: reviewId } }),
    "Could not open the review.",
    { refetchInterval: (query) => (query.state.data?.reviewing ? REVIEWING_POLL_MS : false) },
  );
  const review = loaded.latest ?? null;
  const loadComments = useCommentStore((s) => s.load);
  const [deciding, setDeciding] = useState(false);

  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: codeKeys.reviewDetail(reviewId) }),
    [client, reviewId],
  );

  const runAgentReview = useCallback(() => {
    if (!review || review.reviewing) return;
    setDeciding(true);
    void reviewsApi
      .agentReview({ params: { review: review.id } })
      .then(() => refresh())
      .catch((e: unknown) => toast.error(errorMessage(e, "Could not start the review.")))
      .finally(() => setDeciding(false));
  }, [review, refresh]);

  const decide = useCallback(
    (finding: FindingView | undefined, action: "add" | "dismiss") => {
      if (!review || !finding) return;
      setDeciding(true);
      void reviewsApi
        .decideFinding({ params: { review: review.id, finding: finding.id }, body: { action } })
        .then(async () => {
          await Promise.all([refresh(), loadComments(githubCommentsKey(review.id))]);
          if (action === "add") toast.success("Added to your review. It is not posted yet.");
        })
        .catch((e: unknown) => toast.error(errorMessage(e, "Could not do that.")))
        .finally(() => setDeciding(false));
    },
    [review, refresh, loadComments],
  );

  return { review, error: loaded.loadError, deciding, runAgentReview, decide };
}
