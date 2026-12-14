import { useEffect } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useMutation } from "@tanstack/react-query";
import { GitPullRequest } from "lucide-react";
import { EmptyState } from "@groot/ui/empty-state";
import { NavButton } from "../../components/shell/NavButton";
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
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
        <NavButton />
        <h1 className="truncate text-sm font-medium">Review</h1>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 items-center justify-center">
        <EmptyState icon={GitPullRequest} title="Opening the pull request" description={pr} />
      </div>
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
