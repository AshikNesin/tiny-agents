import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "../errors";
import { reviewsApi } from "../reviews-api";
import { useResource } from "../../queries/resource";
import { githubCommentsKey, useCommentStore } from "./comments";
import { codeKeys } from "./keys";
import type { FindingView, PullReviewView, ReviewInboxSettings } from "../../../shared/api/reviews";

const REVIEWING_POLL_MS = 3000;

export function useOpenReviews() {
  return useResource(codeKeys.reviews(), () => reviewsApi.list(), "Could not load your reviews.");
}

export function useReviewInbox() {
  return useResource(
    codeKeys.reviewInbox(),
    () => reviewsApi.inbox(),
    "Could not read your review requests.",
  );
}

export function useReviewInboxSettings() {
  return useResource(
    codeKeys.reviewInboxSettings(),
    () => reviewsApi.settings(),
    "Could not read your review list settings.",
  );
}

export function useReviewThreads(reviewId: string | undefined) {
  return useResource(
    codeKeys.reviewThreads(reviewId),
    () => reviewsApi.threads({ params: { review: reviewId! } }),
    "",
    { enabled: Boolean(reviewId) },
  );
}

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

  const saveInboxSettings = useCallback(
    async (change: Partial<ReviewInboxSettings>) => {
      try {
        client.setQueryData(
          codeKeys.reviewInboxSettings(),
          await reviewsApi.saveSettings({ body: change }),
        );
        void client.invalidateQueries({ queryKey: codeKeys.reviewInbox() });
      } catch (error) {
        toast.error(errorMessage(error, "Could not save the review list settings."));
      }
    },
    [client],
  );

  return { open, archive, saveInboxSettings };
}

export function usePullReview(reviewId: string) {
  const client = useQueryClient();
  const detailKey = codeKeys.reviewDetail(reviewId);
  const loaded = useResource(
    detailKey,
    () => reviewsApi.get({ params: { review: reviewId } }),
    "Could not open the review.",
    { refetchInterval: (query) => (query.state.data?.reviewing ? REVIEWING_POLL_MS : false) },
  );
  const review = loaded.latest ?? null;
  const actions = useReviewActions();
  const loadComments = useCommentStore((s) => s.load);
  const [updating, setUpdating] = useState(false);
  const [deciding, setDeciding] = useState(false);

  const setReview = useCallback(
    (next: PullReviewView) => client.setQueryData(codeKeys.reviewDetail(reviewId), next),
    [client, reviewId],
  );
  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: codeKeys.reviewDetail(reviewId) }),
    [client, reviewId],
  );
  const rereadThreads = useCallback(
    () => client.invalidateQueries({ queryKey: codeKeys.reviewThreads(reviewId) }),
    [client, reviewId],
  );

  const setHead = (headSha: string) => {
    if (!review) return;
    setReview({ ...review, headSha });
    void rereadThreads();
  };

  const update = async () => {
    if (!review) return;
    setUpdating(true);
    try {
      const next = await actions.open(review.url);
      void rereadThreads();
      void client.invalidateQueries({ queryKey: codeKeys.reviewFiles(next.key) });
      if (next.headSha !== review.headSha) toast.success("Moved to the PR's latest commit.");
    } catch (e) {
      toast.error(errorMessage(e, "Could not update the review."));
    } finally {
      setUpdating(false);
    }
  };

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

  const close = () => (review ? actions.archive(review) : Promise.resolve(false));

  return {
    review,
    error: loaded.loadError,
    setReview,
    setHead,
    updating,
    update,
    deciding,
    runAgentReview,
    decide,
    close,
  };
}
