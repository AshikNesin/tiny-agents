import type { LucideIcon } from "lucide-react";
import { AlertCircle } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "./lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  variant?: "default" | "destructive";
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "default",
  className,
}: EmptyStateProps) {
  const destructive = variant === "destructive";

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
};

export function ErrorState({ icon = AlertCircle, title, ...props }: ErrorStateProps) {
  return <EmptyState icon={icon} title={title} variant="destructive" {...props} />;
}
