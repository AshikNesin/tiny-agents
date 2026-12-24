import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, ExternalLink } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@groot/ui/alert";
import { Button } from "@groot/ui/button";
import { Card } from "@groot/ui/card";
import { ErrorState } from "@groot/ui/empty-state";
import { LoadingSpinner } from "@groot/ui/loading-spinner";
import type { AuthorizationRequestView } from "@groot/core/mcp/mcp.schema";
import { toastError } from "@groot/shell/lib/feedback";
import { QueryView, usePageQuery } from "@groot/shell/lib/query-view";
import { useShellConfig } from "@groot/shell/lib/shell-config";
import { mcpAccountApi } from "@groot/shell/services/mcp";
import { useAuthStore } from "@groot/shell/store/auth";
import { AuthBrand, AuthColumn } from "../auth/Login";

function isFramed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export const navigation = {
  assign: (url: string) => window.location.assign(url),
};

function Shell({ children }: { children: ReactNode }) {
  const { icon: BrandMark, label: brandLabel } = useShellConfig().brand;
  return (
    <AuthColumn>
      <AuthBrand icon={BrandMark} label={brandLabel} />
      {children}
    </AuthColumn>
  );
}

function Problem({ title, description }: { title: string; description: string }) {
  return (
    <Shell>
      <Alert variant="destructive">
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{description}</AlertDescription>
      </Alert>
    </Shell>
  );
}

function Request({ request }: { request: AuthorizationRequestView }) {
  const email = useAuthStore((state) => state.user?.email);
  const [pending, setPending] = useState<"approve" | "deny" | null>(null);

  const decide = async (approve: boolean) => {
    setPending(approve ? "approve" : "deny");
    try {
      const { redirectTo } = await mcpAccountApi.decide({
        params: { id: request.id },
        body: { approve },
      });
      navigation.assign(redirectTo);
    } catch (error) {
      setPending(null);
      toastError(error, { title: "Couldn’t send your answer", fallback: "Try connecting again." });
    }
  };

  const { client } = request;
  return (
    <Shell>
      <h1 className="text-xl font-medium">Connect {client.name}?</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {client.kind === "metadata-document" && client.host ? (
          <>
            Published by <span className="font-medium text-foreground">{client.host}</span>.
          </>
        ) : (
          "This app registered itself; its name is not verified."
        )}{" "}
        {client.uri && (
          <a
            href={client.uri}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 underline underline-offset-2"
          >
            Website
            <ExternalLink className="size-3" />
          </a>
        )}
      </p>

      <Card className="mt-6 gap-3 px-4">
        <p className="text-sm font-medium">It will be able to:</p>
        <ul className="space-y-2">
          {request.scopes.map((scope) => (
            <li key={scope.name} className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {scope.description}
            </li>
          ))}
        </ul>
        {email && (
          <p className="text-xs text-muted-foreground">
            Signed in as <span className="font-medium text-foreground">{email}</span>.
          </p>
        )}
      </Card>

      <p className="mt-4 text-sm text-muted-foreground">
        After you answer, you go to{" "}
        <span className="font-medium break-all text-foreground">{request.redirectHost}</span>.
      </p>
      {request.redirectIsLoopback && (
        <Alert className="mt-4">
          <AlertTitle>A program on this computer is asking</AlertTitle>
          <AlertDescription>
            Approve only if you just started connecting from a desktop app or CLI yourself.
          </AlertDescription>
        </Alert>
      )}

      <div className="mt-6 flex gap-2">
        <Button
          variant="outline"
          className="flex-1"
          disabled={pending !== null}
          onClick={() => void decide(false)}
        >
          {pending === "deny" ? "Declining…" : "Decline"}
        </Button>
        <Button className="flex-1" disabled={pending !== null} onClick={() => void decide(true)}>
          {pending === "approve" ? "Connecting…" : "Allow"}
        </Button>
      </div>
    </Shell>
  );
}

export function Consent() {
  const [params] = useSearchParams();
  const framed = isFramed();
  const id = params.get("request");
  const error = params.get("error");

  if (framed) {
    return (
      <Problem
        title="Open this page in its own window"
        description="Approving an app is not allowed inside another site's frame."
      />
    );
  }
  if (error !== null) {
    return (
      <Problem
        title="This app can’t connect"
        description={params.get("error_description") ?? error}
      />
    );
  }
  if (id === null) {
    return (
      <Problem
        title="Nothing to approve"
        description="Start connecting from your MCP client; it opens this page for you."
      />
    );
  }
  return <PendingRequest id={id} />;
}

function PendingRequest({ id }: { id: string }) {
  const request = usePageQuery({
    queryKey: ["mcp", "authorization", id],
    queryFn: () => mcpAccountApi.authorization({ params: { id } }),
    retry: false,
  });
  return (
    <QueryView
      query={request}
      subject="the request"
      neverStale
      loading={
        <div className="flex min-h-dvh items-center justify-center bg-background">
          <LoadingSpinner size="md" />
        </div>
      }
      error={({ title, message, gone, retry }) =>
        gone ? (
          <Problem title="This request is no longer valid" description={message} />
        ) : (
          <Shell>
            <ErrorState title={title} description={message} onRetry={retry} />
          </Shell>
        )
      }
    >
      {(loaded) => <Request request={loaded} />}
    </QueryView>
  );
}
