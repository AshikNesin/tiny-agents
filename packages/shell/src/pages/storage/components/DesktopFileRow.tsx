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
          onClick={() => {
            if (file.isDirectory) {
              onNavigate(file.key);
            }
          }}
          disabled={!file.isDirectory}
        >
          {file.isDirectory ? (
            <Folder className="size-4 text-muted-foreground" />
          ) : (
            <FileIcon className="size-4 text-muted-foreground" />
          )}
          <span className={file.isDirectory ? "font-medium" : ""}>{file.name}</span>
        </button>
      </TableCell>
      <TableCell className="text-muted-foreground">
        {file.isDirectory ? "-" : formatBytes(file.size)}
      </TableCell>
      <TableCell className="text-muted-foreground">
        {file.lastModified ? formatDate(file.lastModified) : "-"}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-0.5 text-muted-foreground">
          {actions.map(({ id, label, ariaLabel, icon: Icon, destructive, run }) => (
            <Button
              key={id}
              variant="ghost"
              size={id === "view" ? "sm" : "icon-sm"}
              className={destructive ? "hover:text-destructive" : undefined}
              onClick={run}
              aria-label={ariaLabel}
            >
              {id === "view" ? label : <Icon />}
            </Button>
          ))}
        </div>
      </TableCell>
    </TableRow>
  );
}
