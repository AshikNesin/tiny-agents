import { ListFilter } from "lucide-react";
import { Button } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import type { FileStatus } from "./workspace-file";

const FILE_STATUS: Record<FileStatus, { letter: string; label: string; tone: string }> = {
  added: { letter: "A", label: "Added", tone: "text-success" },
  modified: { letter: "M", label: "Modified", tone: "text-muted-foreground" },
  deleted: { letter: "D", label: "Deleted", tone: "text-destructive" },
};

export function StatusFilter({
  hidden,
  onHidden,
}: {
  hidden: Set<FileStatus>;
  onHidden(hidden: Set<FileStatus>): void;
}) {
  return (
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
      <DropdownMenuContent align="end" className="w-44">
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
            <span className={cn("w-3 font-mono text-xs", FILE_STATUS[status].tone)}>
              {FILE_STATUS[status].letter}
            </span>
            {FILE_STATUS[status].label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
