import { type ReactNode, useRef } from "react";
import { Folder, Home, Upload } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Breadcrumbs } from "@groot/ui/breadcrumb";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { SkeletonList, SkeletonTable } from "@groot/ui/loading-skeleton";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@groot/ui/table";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { QueryView } from "@groot/shell/lib/query-view";

import { DesktopFileRow } from "./components/DesktopFileRow";
import { MobileFileCard } from "./components/MobileFileCard";
import { TextInputDialog } from "./components/TextInputDialog";

import { type StorageSelection, useStorageBrowser } from "./hooks/useStorageBrowser";
import type { StorageFile } from "./hooks/useStorage";

interface StorageProps {
  onView?: (file: StorageFile) => void;
}

function ListingSkeleton() {
  return (
    <>
      <SkeletonList className="md:hidden" rows={3} leading="square" secondaryLine />
      <SkeletonTable className="hidden md:block" columns={5} rows={6} />
    </>
  );
}

export function Storage({ onView }: StorageProps = {}) {
  const { listing, path, crumbs, selectionIn, dialog, actions, fileActions, pending } =
    useStorageBrowser({ onView });
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const onUploadChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    void actions.upload(Array.from(input.files ?? [])).finally(() => {
      input.value = "";
    });
  };

  const headerActions = (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => actions.openDialog({ kind: "createFolder" })}
      >
        New folder
      </Button>
      <Button size="sm" onClick={() => uploadInputRef.current?.click()} disabled={pending.upload}>
        <Upload />
        Upload
      </Button>
    </>
  );

  const breadcrumb = (
    <Breadcrumbs page={crumbs.at(-1)?.name}>
      <button type="button" onClick={() => actions.open("")} aria-label="Go to root folder">
        <Home className="size-4" />
      </button>
      {crumbs.slice(0, -1).map((crumb) => (
        <button key={crumb.path} type="button" onClick={() => actions.open(crumb.path)}>
          {crumb.name}
        </button>
      ))}
    </Breadcrumbs>
  );

  const renameTarget = dialog?.kind === "rename" ? dialog.file : null;

  const body = (list: ReactNode, selection?: StorageSelection) => (
    <>
      {selection && (selection.keys.length > 0 || selection.fileCount > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selection.fileCount > 0 && (
            <Button variant="ghost" size="sm" onClick={selection.selectAll}>
              Select all files
            </Button>
          )}
          {selection.keys.length > 0 && (
            <>
              <Button variant="ghost" size="sm" onClick={selection.clear}>
                Clear ({selection.keys.length})
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive"
                onClick={() => void selection.remove()}
                disabled={pending.remove}
              >
                Delete
              </Button>
            </>
          )}
        </div>
      )}
      {list}
    </>
  );

  return (
    <PageLayout
      title="Storage"
      actions={headerActions}
      breadcrumb={crumbs.length > 0 ? breadcrumb : undefined}
      maxWidth="5xl"
    >
      <input
        ref={uploadInputRef}
        type="file"
        className="hidden"
        multiple
        onChange={onUploadChange}
      />

      <QueryView
        query={listing}
        subject="files"
        loading={body(<ListingSkeleton />)}
        error={({ title, message, retry }) =>
          body(<ErrorState title={title} description={message} onRetry={retry} />)
        }
        empty={body(
          <EmptyState
            icon={Folder}
            title="No files found"
            description="This folder is empty. Upload files or create a new folder."
          />,
        )}
      >
        {(files) => {
          const selection = selectionIn(files);
          return body(
            <>
              <ul className="divide-y divide-border md:hidden" aria-label="Files">
                {files.map((file) => (
                  <li key={file.key}>
                    <MobileFileCard
                      file={file}
                      selected={selection.has(file.key)}
                      onToggle={selection.toggle}
                      onNavigate={actions.open}
                      actions={fileActions(file)}
                    />
                  </li>
                ))}
              </ul>

              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <span className="sr-only">Select file</span>
                      </TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead>Modified</TableHead>
                      <TableHead className="text-right">
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {files.map((file) => (
                      <DesktopFileRow
                        key={file.key}
                        file={file}
                        selected={selection.has(file.key)}
                        onToggle={selection.toggle}
                        onNavigate={actions.open}
                        actions={fileActions(file)}
                      />
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>,
            selection,
          );
        }}
      </QueryView>

      <TextInputDialog
        open={dialog?.kind === "createFolder"}
        onOpenChange={(open) => !open && actions.closeDialog()}
        title="Create new folder"
        description={`Enter a name for the new folder in ${path || "root"}`}
        label="Folder name"
        placeholder="my-folder"
        submitLabel="Create"
        pendingLabel="Creating..."
        pending={pending.createFolder}
        onSubmit={(name) => void actions.createFolder(name)}
      />

      <TextInputDialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => !open && actions.closeDialog()}
        title="Rename file"
        description="Enter a new name for the file"
        label="New name"
        placeholder="filename.txt"
        initialValue={renameTarget?.name}
        hint={renameTarget ? `Current: ${renameTarget.name}` : undefined}
        submitLabel="Rename"
        pendingLabel="Renaming..."
        pending={pending.rename}
        onSubmit={(newName) => renameTarget && void actions.rename(renameTarget, newName)}
      />
    </PageLayout>
  );
}
