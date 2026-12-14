import { Button } from "@groot/ui/button";
import { Checkbox } from "@groot/ui/checkbox";
import { cn } from "@groot/ui/lib/utils";
import type { StorageFile } from "@groot/shell/pages/storage/hooks/useStorage";
import type { FileAction } from "@groot/shell/pages/storage/hooks/useStorageBrowser";
import { File as FileIcon, Folder } from "lucide-react";
import { formatBytes, formatDate } from "@groot/shell/lib/utils";

type Props = {
  file: StorageFile;
  selected: boolean;
  onToggle: (key: string) => void;
  onNavigate: (key: string) => void;
  actions: FileAction[];
};

export function MobileFileCard({ file, selected, onToggle, onNavigate, actions }: Props) {
  const meta = [
    file.isDirectory ? null : formatBytes(file.size),
    file.lastModified ? formatDate(file.lastModified) : null,
  ].filter(Boolean);
  return (
    <div className={cn("flex min-h-11 items-center gap-3 py-2.5", selected && "bg-muted/60")}>
      {!file.isDirectory && (
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggle(file.key)}
          onClick={(e) => e.stopPropagation()}
          aria-label={`Select ${file.name}`}
        />
      )}
      <div className="min-w-0 flex-1">
        {file.isDirectory ? (
          <button
            type="button"
            className="flex max-w-full items-center gap-2 text-sm font-medium"
            onClick={() => onNavigate(file.key)}
          >
            <Folder className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{file.name}</span>
          </button>
        ) : (
          <p className="flex items-center gap-2 text-sm">
            <FileIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{file.name}</span>
          </p>
        )}
        {meta.length > 0 && <p className="text-xs text-muted-foreground">{meta.join(" · ")}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
        {actions.map(({ id, ariaLabel, icon: Icon, destructive, run }) => (
          <Button
            key={id}
            variant="ghost"
            size="icon-sm"
            className={destructive ? "hover:text-destructive" : undefined}
            onClick={run}
            aria-label={ariaLabel}
          >
            <Icon />
          </Button>
        ))}
      </div>
    </div>
  );
}
