import { Navigate, useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { EmptyState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { useCredentialRequest } from "../../queries/vault";
import { CredentialRequestForm } from "../../components/vault/CredentialRequestForm";

export function CredentialRequestSheet({ taskId }: { taskId: number }) {
  const navigate = useNavigate();
  const resource = useCredentialRequest(taskId);
  const done = () => void navigate("/chats");

  if (resource.status !== "ready") {
    return (
      <PageLayout title="Credential request" backTo="/chats">
        {resource.status === "failed" ? (
          <EmptyState icon={Lock} title="Nothing to fill" description={resource.loadError} />
        ) : (
          <SkeletonList rows={3} trailing={false} />
        )}
      </PageLayout>
    );
  }

  const request = resource.data;
  if (request.bot) {
    const focus = new URLSearchParams({ focus: `credentials:${taskId}` });
    return <Navigate replace to={`/chats/${encodeURIComponent(request.bot.id)}?${focus}`} />;
  }
  const botName = "A bot";

  return (
    <PageLayout title={request.title} backTo="/chats">
      <div className="max-w-md space-y-6">
        <div className="space-y-1">
          <p className="text-sm text-foreground">
            {botName} asked: “{request.purpose}”
          </p>
          <p className="text-xs text-muted-foreground">
            Only filled on{" "}
            <span className="font-mono break-all text-foreground">{request.origin}</span>
            {request.frameOrigin ? `, in its sign-in frame from ${request.frameOrigin}` : ""}
          </p>
        </div>

        <CredentialRequestForm taskId={taskId} request={request} onSettled={done} />
      </div>
    </PageLayout>
  );
}
