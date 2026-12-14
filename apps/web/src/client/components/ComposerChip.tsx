import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";

export function ComposerChip({
  icon,
  label,
  tone,
  onRemove,
  removeLabel,
}: {
  icon: ReactNode;
  label: string;
  tone?: "destructive";
  onRemove(): void;
  removeLabel: string;
}) {
  return (
    <span
      className={cn(
        "bg-muted text-muted-foreground flex h-6 items-center gap-1 rounded-md pr-0.5 pl-1.5 text-xs",
        tone === "destructive" && "text-destructive",
      )}
    >
      {icon}
      <span className="max-w-40 truncate">{label}</span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="hover:bg-background hover:text-foreground rounded-sm p-0.5"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
