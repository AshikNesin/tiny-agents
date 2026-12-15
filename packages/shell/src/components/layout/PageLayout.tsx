import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, PanelLeft } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { useShellConfig } from "../../lib/shell-config";
import { PageContainer } from "./PageContainer";

interface PageLayoutProps {
  children: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumb?: ReactNode;
  titleAdornment?: ReactNode;
  className?: string;
  maxWidth?: "full" | "7xl" | "6xl" | "5xl" | "4xl" | "3xl";
  backTo?: string;
  navButton?: boolean;
}

export function PageLayout({
  children,
  title,
  description,
  actions,
  breadcrumb,
  titleAdornment,
  className,
  maxWidth = "3xl",
  backTo,
  navButton = true,
}: PageLayoutProps) {
  const navigate = useNavigate();
  const { openNav } = useShellConfig();
  return (
    <div className={cn("flex min-h-full flex-col", className)}>
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-3 sm:px-4">
        {backTo ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ml-1"
            onClick={() => navigate(backTo)}
            aria-label="Back"
          >
            <ArrowLeft className="size-4" />
          </Button>
        ) : openNav && navButton ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ml-1 md:hidden md:in-data-[sidebar=collapsed]:inline-flex"
            onClick={openNav}
            aria-label="Open menu"
          >
            <PanelLeft className="size-4" />
          </Button>
        ) : null}
        <h1 className="min-w-0 truncate text-sm font-medium text-foreground">{title}</h1>
        {titleAdornment}
        {actions && <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>}
      </header>
      <PageContainer
        maxWidth={maxWidth}
        className="w-full flex-1 px-4 pb-[max(4rem,calc(env(safe-area-inset-bottom)+1.5rem))] pt-6 sm:px-6"
      >
        {breadcrumb && <div className="mb-4">{breadcrumb}</div>}
        {description && <div className="mb-6 text-sm text-muted-foreground">{description}</div>}
        <div className="space-y-8">{children}</div>
      </PageContainer>
    </div>
  );
}
