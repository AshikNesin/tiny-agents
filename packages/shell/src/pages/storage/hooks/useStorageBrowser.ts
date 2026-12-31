import { useMemo, useState } from "react";
import { parseAsString, useQueryState } from "nuqs";
import type { LucideIcon } from "lucide-react";
import type { PageQuery } from "@groot/shell/lib/query-view";
import { storageFileActions } from "./storageFileActions.internal";
import { useStorageFiles, type StorageFile } from "./useStorage";
import { useStorageMutations } from "./useStorageMutations.internal";
import { useStorageSelection } from "./useStorageSelection.internal";

export interface StorageCrumb {
  name: string;
  path: string;
}

export type StorageDialog = { kind: "createFolder" } | { kind: "rename"; file: StorageFile };

export interface FileAction {
  id: "view" | "download" | "rename" | "delete";
  label: string;
  ariaLabel: string;
  icon: LucideIcon;
  destructive?: boolean;
  run: () => void;
}

export interface StorageSelection {
  keys: string[];
  has: (key: string) => boolean;
  toggle: (key: string) => void;
  selectAll: () => void;
  clear: () => void;
  remove: () => Promise<void>;
  fileCount: number;
}

export interface StorageBrowserActions {
  open: (folder: string) => void;
  refresh: () => void;
  openDialog: (dialog: StorageDialog) => void;
  closeDialog: () => void;
  upload: (files: File[]) => Promise<void>;
  createFolder: (name: string) => Promise<void>;
  rename: (file: StorageFile, newName: string) => Promise<void>;
  removeFile: (file: StorageFile) => Promise<void>;
  removeFolder: (folder: StorageFile) => Promise<void>;
  view: (file: StorageFile) => Promise<void>;
  download: (file: StorageFile) => Promise<void>;
  downloadFolder: (folderKey: string) => void;
}

export interface StorageBrowser {
  listing: PageQuery<StorageFile[]>;
  path: string;
  crumbs: StorageCrumb[];
  selectionIn: (files: StorageFile[]) => StorageSelection;
  dialog: StorageDialog | null;
  actions: StorageBrowserActions;
  fileActions: (file: StorageFile) => FileAction[];
  pending: { upload: boolean; createFolder: boolean; rename: boolean; remove: boolean };
}

export interface StorageBrowserOptions {
  onView?: (file: StorageFile) => void;
}

function crumbsOf(path: string): StorageCrumb[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((name, index) => ({ name, path: `${parts.slice(0, index + 1).join("/")}/` }));
}

export function useStorageBrowser({ onView }: StorageBrowserOptions = {}): StorageBrowser {
  const [path, setPath] = useQueryState("path", parseAsString.withDefault(""));
  const listing = useStorageFiles(path);
  const crumbs = useMemo(() => crumbsOf(path), [path]);
  const [dialog, setDialog] = useState<StorageDialog | null>(null);
  const { selectionIn, forget } = useStorageSelection(path);
  const { upload, createFolder, rename, removeFiles, removeFolder, view, download, downloadZip } =
    useStorageMutations({ path, forget, closeDialog: () => setDialog(null) });

  const actions: StorageBrowserActions = {
    open: (folder) => void setPath(folder),
    refresh: () => void listing.refetch(),
    openDialog: setDialog,
    closeDialog: () => setDialog(null),
    upload: async (list) => {
      if (list.length > 0) await upload.run(list);
    },
    createFolder: async (name) => {
      await createFolder.run(name);
    },
    rename: async (file, newName) => {
      await rename.run({ file, newName });
    },
    removeFile: async (file) => {
      await removeFiles.run([file.key]);
    },
    removeFolder: async (folder) => {
      await removeFolder.run(folder.key);
    },
    view: async (file) => {
      if (onView) onView(file);
      else await view.run(file);
    },
    download: async (file) => {
      await download.run(file);
    },
    downloadFolder: (folderKey) => void downloadZip.run(folderKey),
  };

  return {
    listing,
    path,
    crumbs,
    selectionIn: (files) => selectionIn(files, removeFiles.run),
    dialog,
    actions,
    fileActions: (file) => storageFileActions(file, actions),
    pending: {
      upload: upload.isPending,
      createFolder: createFolder.isPending,
      rename: rename.isPending,
      remove: removeFiles.isPending || removeFolder.isPending,
    },
  };
}
