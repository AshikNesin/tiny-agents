import { Button } from "@groot/ui/button";
import { Checkbox } from "@groot/ui/checkbox";
import { TableCell, TableRow } from "@groot/ui/table";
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

export function DesktopFileRow({ file, selected, onToggle, onNavigate, actions }: Props) {
  const view = actions.find((action) => action.id === "view");
  return (
    <TableRow data-state={selected ? "selected" : undefined}>
      <TableCell>
        {!file.isDirectory && (
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggle(file.key)}
            aria-label={`Select ${file.name}`}
          />
        )}
      </TableCell>
      <TableCell>
        <button
          type="button"
          className="flex w-full items-center gap-2 text-left"
          onClick={() => (file.isDirectory ? onNavigate(file.key) : view?.run())}
          aria-label={file.isDirectory ? undefined : view?.ariaLabel}
        >
          {file.isDirectory ? (
            <Folder className="size-4 text-muted-foreground" />
          ) : (
            <FileIcon className="size-4 text-muted-foreground" />
          )}
          <span className={file.isDirectory ? "font-medium" : undefined}>{file.name}</span>
        </button>
      </TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">
        {file.isDirectory ? "-" : formatBytes(file.size)}
      </TableCell>
      <TableCell className="text-muted-foreground">
        {file.lastModified ? formatDate(file.lastModified) : "-"}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-0.5 text-muted-foreground">
          {actions
            .filter((action) => action !== view)
            .map(({ id, ariaLabel, icon: Icon, destructive, run }) => (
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
      </TableCell>
    </TableRow>
  );
}
