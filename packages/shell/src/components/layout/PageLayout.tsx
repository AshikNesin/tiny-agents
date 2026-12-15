import type { ReactNode } from "react";
import { cn } from "@groot/ui/lib/utils";
import { PageContainer } from "./PageContainer";
import { PageHeader } from "./PageHeader";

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
}: PageLayoutProps) {
  return (
    <div className={cn("flex min-h-full flex-col", className)}>
      <PageHeader
        title={title}
        back={backTo ? { to: backTo, label: "Back" } : undefined}
        actions={actions}
        sticky
      >
        {titleAdornment}
      </PageHeader>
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
