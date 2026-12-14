import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { Input } from "@groot/ui/input";
import { listRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import type { StatusTone } from "../../shared/machines/status-label";

export const rowClass = listRowClass;

export const rowsClass = "divide-y divide-border";

export const codeBlockClass =
  "max-h-96 overflow-auto rounded-lg bg-muted/50 p-3 font-mono text-xs whitespace-pre-wrap break-words text-foreground";

export const sectionLabelClass = "text-xs font-medium text-muted-foreground";

const TONE: Record<StatusTone, { dot: string; text: string }> = {
  neutral: { dot: "bg-muted-foreground/60", text: "text-muted-foreground" },
  strong: { dot: "bg-foreground", text: "text-foreground" },
  info: { dot: "bg-info", text: "text-muted-foreground" },
  success: { dot: "bg-success", text: "text-muted-foreground" },
  warning: { dot: "bg-warning", text: "text-warning" },
  danger: { dot: "bg-destructive", text: "text-destructive" },
  accent: { dot: "bg-primary", text: "text-muted-foreground" },
};

export function StatusDot({
  tone,
  children,
  className,
}: {
  tone: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  const look = TONE[tone];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap",
        look.text,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", look.dot)} />
      {children}
    </span>
  );
}

export function SearchField({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-9 min-w-0 items-center gap-2 border-b border-border px-2 focus-within:border-ring",
        className,
      )}
    >
      <Search className="size-4 shrink-0 text-muted-foreground/70" />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
        maxLength={200}
        className="h-8 rounded-none border-0 bg-transparent px-0 focus-visible:ring-0 dark:bg-transparent"
      />
    </div>
  );
}

export function SettingsRow({
  label,
  description,
  children,
  className,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 py-3 min-[32rem]:flex-row min-[32rem]:items-center min-[32rem]:justify-between min-[32rem]:gap-4",
        className,
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{label}</p>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}
