import type { ReactNode } from "react";
import { ListFilter, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { OPEN_SEARCH } from "./DiffTree";
import type { FileStatus } from "./workspace-file";

const FILE_STATUS: Record<FileStatus, { letter: string; label: string; tone: string }> = {
  added: { letter: "A", label: "Added", tone: "text-success" },
  modified: { letter: "M", label: "Modified", tone: "text-info" },
  deleted: { letter: "D", label: "Deleted", tone: "text-destructive" },
};

export function Sidebar({
  hidden,
  onHidden,
  onClose,
  footer,
  children,
}: {
  hidden: Set<FileStatus>;
  onHidden(hidden: Set<FileStatus>): void;
  onClose?: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 px-2">
        <h2 className="flex-1 px-1 text-sm font-medium">Files</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Search files"
          title="Search files"
          className="text-muted-foreground"
          onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH))}
        >
          <Search />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Filter by status"
                title="Filter by status"
                className={cn(hidden.size > 0 ? "text-foreground" : "text-muted-foreground")}
              />
            }
          >
            <ListFilter />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel>Show files</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {(["added", "modified", "deleted"] as const).map((status) => (
              <DropdownMenuCheckboxItem
                key={status}
                checked={!hidden.has(status)}
                onCheckedChange={(on) => {
                  const next = new Set(hidden);
                  if (on) next.delete(status);
                  else next.add(status);
                  onHidden(next);
                }}
                onSelect={(e) => e.preventDefault()}
              >
                <span className={cn("w-3 font-medium", FILE_STATUS[status].tone)}>
                  {FILE_STATUS[status].letter}
                </span>
                {FILE_STATUS[status].label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {onClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close files"
            className="text-muted-foreground"
            onClick={onClose}
          >
            <X />
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {footer}
    </div>
  );
}

export function DiffStats({
  files,
  viewed,
  additions,
  deletions,
  onRefresh,
}: {
  files: number;
  viewed: number | null;
  additions: number;
  deletions: number;
  onRefresh(): void;
}) {
  const row = (label: string, value: ReactNode) => (
    <div className="border-border flex items-center justify-between border-t py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <section
      aria-label="Diff stats"
      className="border-border shrink-0 border-t px-3 pt-2 pb-3 text-xs"
    >
      <div className="flex items-center justify-between pb-1">
        <h2 className="text-muted-foreground font-medium">Diff stats</h2>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onRefresh}
          aria-label="Refresh changes"
          title="Refresh changes"
          className="text-muted-foreground"
        >
          <RefreshCw />
        </Button>
      </div>
      <dl>
        {row("Files", files)}
        {viewed !== null && row("Viewed", `${viewed} of ${files}`)}
        {row("Additions", <span className="text-success">{additions.toLocaleString()}</span>)}
        {row("Deletions", <span className="text-destructive">{deletions.toLocaleString()}</span>)}
      </dl>
    </section>
  );
}
