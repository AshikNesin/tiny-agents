import { useRouteError } from "react-router-dom";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { CrashScreen, FullCrashScreen } from "../CrashScreen";

export function PageError() {
  return (
    <PageLayout title="Error">
      <CrashScreen error={useRouteError()} contained />
    </PageLayout>
  );
}

export function AppError() {
  return <FullCrashScreen error={useRouteError()} />;
}
