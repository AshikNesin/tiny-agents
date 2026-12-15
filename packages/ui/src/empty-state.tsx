import type { LucideIcon } from "lucide-react";
import { AlertCircle } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "./lib/utils";
import { Button } from "./button";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  variant?: "default" | "destructive";
  size?: "page" | "row";
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "default",
  size = "page",
  className,
}: EmptyStateProps) {
  const destructive = variant === "destructive";

  if (size === "row") {
    return (
      <div className={cn("flex min-h-14 items-center gap-3 px-2 py-2.5", className)}>
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm", destructive ? "text-destructive" : "text-muted-foreground")}>
            {title}
          </p>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
    );
  }

  return (
    <div
      className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}
    >
      <Icon
        className={cn("mb-3 size-5", destructive ? "text-destructive" : "text-muted-foreground/70")}
      />
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4 flex items-center gap-2">{action}</div>}
    </div>
  );
}

type ErrorStateProps = Omit<EmptyStateProps, "variant" | "icon"> & {
  icon?: LucideIcon;
  onRetry?: () => unknown;
};

export function ErrorState({
  icon = AlertCircle,
  title,
  onRetry,
  action,
  ...props
}: ErrorStateProps) {
  const retry = onRetry && (
    <Button variant="outline" onClick={() => void onRetry()}>
      Retry
    </Button>
  );
  return (
    <EmptyState
      icon={icon}
      title={title}
      variant="destructive"
      action={action ?? retry}
      {...props}
    />
  );
}
