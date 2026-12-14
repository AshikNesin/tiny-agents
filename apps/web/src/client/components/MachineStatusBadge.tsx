import { cn } from "@groot/ui/lib/utils";
import type { StatusLabels, StatusTone } from "../../shared/machines/status-label";

const DANGER_TEXT = "text-[color-mix(in_oklch,var(--destructive)_65%,var(--foreground))]";

const STATUS_TONE: Record<StatusTone, { text: string; dot: string }> = {
  neutral: { text: "text-muted-foreground", dot: "bg-muted-foreground" },
  strong: { text: "text-foreground", dot: "bg-foreground" },
  info: { text: "text-info", dot: "bg-info" },
  success: { text: "text-success", dot: "bg-success" },
  warning: { text: "text-warning", dot: "bg-warning" },
  danger: { text: DANGER_TEXT, dot: "bg-destructive" },
  accent: { text: "text-primary", dot: "bg-primary" },
};

export function statusTextClass(tone: StatusTone): string {
  return STATUS_TONE[tone].text;
}

export function MachineStatusBadge<Status extends string>({
  status,
  labels,
  plain = false,
  className,
}: {
  status: Status;
  labels: StatusLabels<Status>;
  plain?: boolean;
  className?: string;
}) {
  const { label, tone } = labels[status];
  const look = STATUS_TONE[tone];
  if (plain) return <span className={cn(look.text, className)}>{label}</span>;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium whitespace-nowrap",
        look.text,
        className,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", look.dot)} aria-hidden />
      {label}
    </span>
  );
}
