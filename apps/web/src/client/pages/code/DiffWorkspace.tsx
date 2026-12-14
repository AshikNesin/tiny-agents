import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ListTree, Pencil, RefreshCw, Search } from "lucide-react";
import { Button, Checkbox, ErrorState, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { parseDiffFromFile, type CodeViewDiffItem, type FileDiffMetadata } from "@pierre/diffs";
import { CodeView, type CodeViewHandle, type CodeViewReactOptions } from "@pierre/diffs/react";
import { Spinner } from "../../components/ui/spinner";
import type { ReviewFileDiff } from "../../../shared/api/code";
import { LightEditor } from "./LightEditor";
import { UNSHOWABLE_TEXT, useBaseOptions } from "./UnifiedDiff";
import { StatusFilter } from "./DiffFilter";
import { OPEN_SEARCH, TREE_ROW, Tree } from "./DiffTree";
import { ids, useFileDiffs } from "./use-file-diffs";
import type { FileStatus, WorkspaceFile } from "./workspace-file";

export function DiffWorkspace<F extends WorkspaceFile>({
  files,
  error,
  scopeKey,
  read,
  onViewed,
  canEdit,
  onSave,
  scope,
  actions,
  empty,
  onRefresh,
}: {
  files: F[] | null;
  error?: string | null;
  scopeKey: string;
  read(path: string): Promise<ReviewFileDiff>;
  onViewed?: (file: F, viewed: boolean) => void;
  canEdit?: (file: F) => boolean;
  onSave?: (path: string, original: string, content: string) => Promise<void>;
  scope?: ReactNode;
  actions?: ReactNode;
  empty: ReactNode;
  onRefresh(): void;
}) {
  const [filesOpen, setFilesOpen] = useState(true);
  const viewable = Boolean(onViewed);
  const [hidden, setHidden] = useState<Set<FileStatus>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const view = useRef<CodeViewHandle<undefined, undefined>>(null);

  const listed = useMemo(() => (files ?? []).filter((f) => !hidden.has(f.status)), [files, hidden]);

  const [folded, setFolded] = useState<Map<string, boolean>>(new Map());
  const isFolded = useCallback(
    (f: F) => folded.get(f.path) ?? (f.isGenerated || (viewable && Boolean(f.viewed))),
    [folded, viewable],
  );
  const fold = (path: string, value: boolean) => setFolded((m) => new Map(m).set(path, value));

  const diffs = useFileDiffs(scopeKey, listed, isFolded, read);

  const toggleViewed = (file: F) => {
    const viewed = !file.viewed;
    fold(file.path, viewed);
    onViewed?.(file, viewed);
  };

  const jump = useCallback((path: string) => {
    setFolded((m) => (m.get(path) === false ? m : new Map(m).set(path, false)));
    requestAnimationFrame(() => view.current?.scrollTo({ type: "item", id: path, align: "start" }));
  }, []);

  const base = useBaseOptions();
  const options = useMemo<CodeViewReactOptions<undefined, undefined>>(
    () => ({
      theme: base.theme,
      themeType: base.themeType,
      diffStyle: "unified",
      overflow: "wrap",
      lineDiffType: "word",
      hunkSeparators: "line-info",
      stickyHeaders: true,
      lineHoverHighlight: "number",
      layout: { paddingTop: 0, gap: 1, paddingBottom: 0 },
      unsafeCSS: `${base.unsafeCSS}\n${DIFF_CSS}`,
    }),
    [base],
  );

  const versions = useRef(new Map<string, { sig: string; version: number }>());
  const parsed = useRef(new WeakMap<ReviewFileDiff, FileDiffMetadata>());
  const items = useMemo(() => {
    return listed.map((f): CodeViewDiffItem<undefined> => {
      const d = diffs.get(f.path);
      const folded = isFolded(f);
      const showable = d && !d.unshowable;
      let fileDiff = showable ? parsed.current.get(d) : undefined;
      if (!fileDiff) {
        fileDiff = parseDiffFromFile(
          { name: f.path, contents: showable ? d.oldContent : "" },
          { name: f.path, contents: showable ? d.newContent : "" },
        );
        if (showable) parsed.current.set(d, fileDiff);
      }
      const key = showable ? `${ids.get(d)}` : "empty";
      const sig = `${key}|${folded}`;
      const seen = versions.current.get(f.path);
      const version = !seen ? 0 : seen.sig === sig ? seen.version : seen.version + 1;
      versions.current.set(f.path, { sig, version });
      return {
        id: f.path,
        type: "diff",
        fileDiff,
        collapsed: folded || !showable,
        version,
      };
    });
  }, [listed, diffs, isFolded]);

  const byPath = useMemo(() => new Map(listed.map((f) => [f.path, f])), [listed]);

  const totals = (files ?? []).reduce(
    (sum, f) => ({
      add: sum.add + f.additions,
      del: sum.del + f.deletions,
      viewed: sum.viewed + Number(Boolean(f.viewed)),
    }),
    { add: 0, del: 0, viewed: 0 },
  );
  const folders = new Set(
    listed.flatMap((f) => {
      const parts = f.path.split("/").slice(0, -1);
      return parts.map((_, depth) => parts.slice(0, depth + 1).join("/"));
    }),
  );
  const treeHeight = Math.min(MAX_TREE_ROWS, listed.length + folders.size) * TREE_ROW + 12;

  const column = (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {error && files && (
        <p className="text-destructive shrink-0 px-3 py-1.5 text-xs">
          {error} Showing the last read.
        </p>
      )}
      {error && !files ? (
        <ErrorState title="Can't read the changes" description={error} />
      ) : !files ? (
        <div className="flex justify-center p-6">
          <Spinner />
        </div>
      ) : files.length === 0 ? (
        empty
      ) : (
        <CodeView<undefined, undefined>
          ref={view}
          items={items}
          options={options}
          className="min-h-0 flex-1 overflow-auto"
          renderHeaderPrefix={(item) => {
            const f = byPath.get(item.id);
            if (!f) return null;
            const shut = isFolded(f) || Boolean(diffs.get(f.path)?.unshowable);
            return (
              <button
                type="button"
                onClick={() => fold(f.path, !isFolded(f))}
                aria-expanded={!shut}
                aria-label={`${shut ? "Unfold" : "Fold"} ${f.path}`}
                data-testid="code-file"
                className="text-muted-foreground hover:text-foreground flex size-6 items-center justify-center rounded"
              >
                {shut ? <ChevronRight className="size-4" /> : <ChevronDown className="size-4" />}
              </button>
            );
          }}
          renderHeaderMetadata={(item) => {
            const f = byPath.get(item.id);
            if (!f) return null;
            const d = diffs.get(f.path);
            const loading = !d && !isFolded(f);
            const editable = onSave && canEdit?.(f) && d && !d.unshowable && f.status !== "deleted";
            return (
              <span className="flex items-center gap-2 font-sans text-xs">
                {loading && <Spinner className="size-3" />}
                {d?.unshowable && (
                  <span className="text-muted-foreground">{UNSHOWABLE_TEXT[d.unshowable]}</span>
                )}
                {f.isGenerated && <span className="text-muted-foreground">Generated</span>}
                <span className={cn("tabular-nums", monoClass)}>
                  {f.additions > 0 && <span className="text-success">+{f.additions}</span>}
                  {f.deletions > 0 && f.additions > 0 && " "}
                  {f.deletions > 0 && <span className="text-destructive">-{f.deletions}</span>}
                </span>
                {editable && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Edit ${f.path}`}
                    title="Edit this file (small changes)"
                    onClick={() => setEditing(f.path)}
                    className="text-muted-foreground"
                  >
                    <Pencil />
                  </Button>
                )}
                {viewable && (
                  <label className="text-muted-foreground flex items-center gap-1.5">
                    <Checkbox
                      checked={Boolean(f.viewed)}
                      onCheckedChange={() => toggleViewed(f)}
                      aria-label={`Viewed ${f.path}`}
                    />
                  </label>
                )}
              </span>
            );
          }}
        />
      )}
      {editing && onSave && diffs.get(editing) && (
        <div className="bg-background absolute inset-0 z-20 flex min-h-0 flex-col overflow-y-auto">
          <LightEditor
            key={editing}
            path={editing}
            content={diffs.get(editing)!.newContent}
            onCancel={() => setEditing(null)}
            onSave={async (text) => {
              await onSave(editing, diffs.get(editing)!.newContent, text);
              setEditing(null);
            }}
          />
        </div>
      )}
    </div>
  );

  const some = Boolean(files && files.length > 0);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="code-review">
      <div className="border-border flex h-10 shrink-0 items-center gap-0.5 border-b px-2">
        <div className="min-w-0 shrink">{scope}</div>
        {actions}
        <span className="flex-1" />
        {files && some && (
          <span className="text-muted-foreground shrink-0 px-1.5 text-xs tabular-nums">
            {viewable
              ? `${totals.viewed}/${files.length} viewed `
              : `${files.length === 1 ? "1 file" : `${files.length} files`} `}
            <span className="text-success">+{totals.add}</span>{" "}
            <span className="text-destructive">-{totals.del}</span>
          </span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn("shrink-0", filesOpen ? "text-foreground" : "text-muted-foreground")}
          aria-label="Files"
          title="Files"
          aria-expanded={filesOpen && some}
          disabled={!some}
          onClick={() => setFilesOpen(!filesOpen)}
        >
          <ListTree />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onRefresh}
          aria-label="Refresh changes"
          title="Refresh changes"
          className="text-muted-foreground shrink-0"
        >
          <RefreshCw />
        </Button>
      </div>
      {filesOpen && some && (
        <nav
          aria-label="Changed files"
          className="border-border flex max-h-[45%] shrink-0 border-b py-1 pr-1"
          style={{ height: treeHeight }}
        >
          {listed.length > 0 ? (
            <Tree files={listed} viewable={viewable} onOpen={jump} />
          ) : (
            <p className="text-muted-foreground flex-1 px-3 py-1.5 text-xs">
              No files match the filter.
            </p>
          )}
          <div className="flex shrink-0 flex-col">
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
            <StatusFilter hidden={hidden} onHidden={setHidden} />
          </div>
        </nav>
      )}
      {column}
    </div>
  );
}

const MAX_TREE_ROWS = 8;

const DIFF_CSS = `
  :host { --diffs-bg: var(--background); }
  [data-deletions-count], [data-additions-count] { display: none; }
  [data-diffs-header] { container-type: scroll-state; container-name: sticky-header; }
  @container sticky-header scroll-state(stuck: top) {
    [data-diffs-header]::after {
      position: absolute; bottom: -1px; left: 0; width: 100%; height: 1px;
      content: ''; background-color: var(--border);
    }
  }
`;
