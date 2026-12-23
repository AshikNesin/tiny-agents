import { useEffect } from "react";
import { useRouteError } from "react-router-dom";
import { ErrorState } from "@groot/ui/empty-state";
import { Button } from "@groot/ui/button";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";

function Crashed() {
  const error = useRouteError();
  useEffect(() => console.error("The page crashed.", error), [error]);
  return (
    <ErrorState
      title="Something went wrong"
      description="This page crashed. Reload to try again."
      action={
        <>
          <Button variant="outline" onClick={() => window.location.reload()}>
            Reload
          </Button>
          <Button variant="ghost" render={<a href="/settings">Settings</a>} />
        </>
      }
    />
  );
}

export function PageError() {
  return (
    <PageLayout title="Something went wrong">
      <Crashed />
    </PageLayout>
  );
}

export function AppError() {
  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center">
      <Crashed />
    </main>
  );
}
