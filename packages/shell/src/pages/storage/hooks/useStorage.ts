import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { contractClient } from "@groot/shell/lib/contract-client";
import { toastError } from "@groot/shell/lib/feedback";
import { usePageQuery } from "@groot/shell/lib/query-view";
import { storageContract } from "@groot/core/storage/storage.schema";
import type { FileInfo, UploadFilesResult } from "@groot/core/storage/storage.schema";

export type StorageFile = FileInfo;
export type UploadResult = UploadFilesResult;

export const storageKeys = {
  root: ["storage"] as const,
  files: (folder: string) => [...storageKeys.root, "files", folder] as const,
};

const client = contractClient(storageContract);

export const storageApi = {
  list: (folder: string) => client.list({ query: { folder: folder || undefined } }),
  upload: (files: File[], folder: string) => client.upload({ form: { file: files, folder } }),
  deleteFiles: (filePaths: string[]) => client.deleteFiles({ body: { filePaths } }),
  createFolder: (folderPath: string) => client.createFolder({ body: { folderPath } }),
  deleteFolder: (folderPath: string) => client.deleteFolder({ params: { folderPath } }),
  rename: (oldPath: string, newPath: string) => client.rename({ body: { oldPath, newPath } }),
  folderZip: (folderPath: string) =>
    client.downloadFolder({ query: { folderPath: folderPath || undefined } }),
};

function saveBlob(blob: Blob, name: string): void {
  const blobUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = name;
  link.click();
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 60_000);
}

export async function downloadFolder(folderPath: string): Promise<void> {
  const name = folderPath.replace(/\/$/, "").split("/").pop() || "storage";
  saveBlob(await storageApi.folderZip(folderPath), `${name}.zip`);
}

export async function downloadFile(filePath: string, name: string): Promise<void> {
  const link = document.createElement("a");
  link.href = client.download.url({ query: { filePath } });
  link.download = name;
  link.click();
}

export async function viewFile(filePath: string): Promise<void> {
  const win = window.open("", "_blank");
  const url = client.download.url({ query: { filePath } });
  if (win) win.location.href = url;
  else window.location.href = url;
}

export function useStorageFiles(folder: string) {
  return usePageQuery({
    queryKey: storageKeys.files(folder),
    queryFn: () => storageApi.list(folder),
  });
}

export function nothingUploaded(count: number): string {
  return count === 1 ? "Unable to upload file" : `None of the ${count} files uploaded`;
}

const MAX_NAMED_FILES = 3;

export function toastFailedUploads({ uploadedFiles, failedFiles }: UploadResult): void {
  const count = failedFiles.length;
  if (count === 0) return;
  if (uploadedFiles.length === 0) {
    toast.error("Upload failed", { description: nothingUploaded(count) });
    return;
  }
  const names = failedFiles
    .slice(0, MAX_NAMED_FILES)
    .map(({ filePath }) => filePath.slice(filePath.lastIndexOf("/") + 1))
    .join(", ");
  const more = count > MAX_NAMED_FILES ? ` and ${count - MAX_NAMED_FILES} more` : "";
  toast.error(`${count} file${count === 1 ? "" : "s"} failed`, { description: names + more });
}

function useStorageMutation<TData, TVars>(
  write: (vars: TVars) => Promise<TData>,
  failure: { title: string; fallback: string },
  onSuccess?: (data: TData) => void,
) {
  const queryClient = useQueryClient();
  return useMutation<TData, Error, TVars>({
    mutationFn: write,
    networkMode: "always",
    onSuccess: async (data) => {
      const refetched = queryClient.invalidateQueries({ queryKey: storageKeys.root });
      onSuccess?.(data);
      await refetched;
    },
    onError: (error) => toastError(error, failure),
  });
}

export function useUploadFiles() {
  return useStorageMutation(
    (params: { files: File[]; folder: string }) => storageApi.upload(params.files, params.folder),
    { title: "Upload failed", fallback: "Unable to upload files" },
    toastFailedUploads,
  );
}

export function useDeleteFiles() {
  return useStorageMutation(storageApi.deleteFiles, {
    title: "Delete failed",
    fallback: "Unable to delete files",
  });
}

export function useCreateFolder() {
  return useStorageMutation(storageApi.createFolder, {
    title: "Failed to create folder",
    fallback: "Please try again",
  });
}

export function useDeleteFolder() {
  return useStorageMutation(storageApi.deleteFolder, {
    title: "Delete failed",
    fallback: "Unable to delete folder",
  });
}

export function useRenameFile() {
  return useStorageMutation(
    (params: { oldPath: string; newPath: string }) =>
      storageApi.rename(params.oldPath, params.newPath),
    { title: "Rename failed", fallback: "Unable to rename file" },
  );
}
