import { useEffect } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";
import { Spinner } from "../../components/ui/spinner";
import { errorMessage } from "../../lib/errors";
import { reviewPath } from "../../lib/code/projects";
import { useReviewActions } from "../../lib/code/reviews";
import { RESOURCE_MUTATION } from "../../queries/resource";

export function OpenReviewLink() {
  const { owner, repo, number } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const openLink = useReviewActions().open;
  const pr = owner && repo && number ? `${owner}/${repo}#${number}` : search.get("pr")?.trim();
  const { mutate: openReview } = useMutation({
    mutationFn: openLink,
    ...RESOURCE_MUTATION,
  });
  useEffect(() => {
    if (!pr) {
      navigate("/tasks", { replace: true });
      return;
    }
    openReview(pr, {
      onSuccess: (review) => navigate(reviewPath(review.id), { replace: true }),
      onError: (error) => {
        toast.error(errorMessage(error, "Could not open that pull request."));
        navigate("/tasks", { replace: true });
      },
    });
  }, [pr, navigate, openReview]);
  return (
    <div className="flex h-dvh items-center justify-center">
      <Spinner />
    </div>
  );
}

export function ReviewRedirect() {
  const { reviewId = "" } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    navigate(reviewPath(reviewId), { replace: true });
  }, [navigate, reviewId]);
  return null;
}
