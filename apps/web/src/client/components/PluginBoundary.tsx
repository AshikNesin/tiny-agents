import { Suspense, type ComponentType, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Puzzle, type LucideIcon, type LucideProps } from "lucide-react";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { CrashScreen } from "./CrashScreen";
import { ErrorBoundary } from "./ErrorBoundary";

function PluginBoundary({
  plugin,
  fallback,
  resetKey,
  children,
}: {
  plugin: string;
  fallback: (error: unknown) => ReactNode;
  resetKey?: string;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary
      fallback={fallback}
      resetKey={resetKey}
      onError={(error) => console.error(`The plugin "${plugin}" failed while it was drawn.`, error)}
    >
      {children}
    </ErrorBoundary>
  );
}

export function containedPage(plugin: string, Page: ComponentType): ComponentType {
  return function PluginPage() {
    const { pathname } = useLocation();
    return (
      <PluginBoundary
        plugin={plugin}
        resetKey={pathname}
        fallback={(error) => (
          <PageLayout title={plugin}>
            <CrashScreen error={error} plugin={plugin} contained />
          </PageLayout>
        )}
      >
        <Page />
      </PluginBoundary>
    );
  };
}

export function containedCard<Props extends object>(
  plugin: string,
  Card: ComponentType<Props>,
): ComponentType<Props> {
  return function PluginCard(props: Props) {
    return (
      <PluginBoundary
        plugin={plugin}
        fallback={(error) => <CrashScreen error={error} plugin={plugin} contained />}
      >
        <Card {...props} />
      </PluginBoundary>
    );
  };
}

export function containedIcon(
  plugin: string,
  Icon: ComponentType<LucideProps> | undefined,
): LucideIcon {
  if (!Icon) return Puzzle;
  function PluginIcon(props: LucideProps) {
    const standIn = <Puzzle {...props} />;
    return (
      <PluginBoundary plugin={plugin} fallback={() => standIn}>
        <Suspense fallback={standIn}>{Icon && <Icon {...props} />}</Suspense>
      </PluginBoundary>
    );
  }
  return PluginIcon as unknown as LucideIcon;
}
