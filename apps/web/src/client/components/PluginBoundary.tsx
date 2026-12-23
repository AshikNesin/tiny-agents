import { Component, Suspense, type ComponentType, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Puzzle, type LucideIcon, type LucideProps } from "lucide-react";
import { Button } from "@groot/ui/button";
import { ErrorState } from "@groot/ui/empty-state";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";

interface PluginBoundaryProps {
  plugin: string;
  fallback: ReactNode;
  resetKey?: string;
  children: ReactNode;
}

interface PluginBoundaryState {
  failed: boolean;
  resetKey: string | undefined;
}

class PluginBoundary extends Component<PluginBoundaryProps, PluginBoundaryState> {
  override state: PluginBoundaryState = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps({ resetKey }: PluginBoundaryProps, state: PluginBoundaryState) {
    return resetKey === state.resetKey ? null : { failed: false, resetKey };
  }

  override componentDidCatch(error: unknown) {
    console.error(`The plugin "${this.props.plugin}" failed while it was drawn.`, error);
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function PluginStopped({ plugin }: { plugin: string }) {
  return (
    <ErrorState
      title={`The plugin "${plugin}" stopped working`}
      description="The rest of the app still works. You can switch the plugin off in Settings."
      action={
        <Button variant="outline" render={<Link to="/settings/plugins" />}>
          Open plugin settings
        </Button>
      }
    />
  );
}

export function containedPage(plugin: string, Page: ComponentType): ComponentType {
  return function PluginPage() {
    const { pathname } = useLocation();
    return (
      <PluginBoundary
        plugin={plugin}
        resetKey={pathname}
        fallback={
          <PageLayout title={plugin}>
            <PluginStopped plugin={plugin} />
          </PageLayout>
        }
      >
        <Page />
      </PluginBoundary>
    );
  };
}

export function containedCard(plugin: string, Card: ComponentType): ComponentType {
  return function PluginCard() {
    return (
      <PluginBoundary plugin={plugin} fallback={<PluginStopped plugin={plugin} />}>
        <Card />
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
      <PluginBoundary plugin={plugin} fallback={standIn}>
        <Suspense fallback={standIn}>{Icon && <Icon {...props} />}</Suspense>
      </PluginBoundary>
    );
  }
  return PluginIcon as unknown as LucideIcon;
}
