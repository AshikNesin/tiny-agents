import type { SkillFile } from "../contract";
import { rowsClass } from "../../../client/components/library";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SkillFileList({ files }: { files: SkillFile[] }) {
  if (files.length === 0) {
    return <p className="text-sm text-muted-foreground">No bundled files.</p>;
  }
  return (
    <ul role="list" className={rowsClass}>
      {files.map((file) => (
        <li key={file.path} className="flex min-h-9 items-center justify-between gap-3 px-2 py-2">
          <span className="truncate font-mono text-xs text-foreground">{file.path}</span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatFileSize(file.content.length)}
          </span>
        </li>
      ))}
    </ul>
  );
}
