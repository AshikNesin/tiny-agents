import { z } from "zod";
import { bytes, defineContract, empty, json } from "../contract";

const fileInfoSchema = z.object({
  key: z.string(),
  name: z.string(),
  size: z.number(),
  lastModified: z.string().nullable(),
  isDirectory: z.boolean(),
});
export type FileInfo = z.infer<typeof fileInfoSchema>;

const uploadFilesResultSchema = z.object({
  uploadedFiles: z.array(z.string()),
  failedFiles: z.array(z.object({ filePath: z.string(), error: z.string() })),
});
export type UploadFilesResult = z.infer<typeof uploadFilesResultSchema>;

export const MAX_UPLOAD_FILES = 50;

const isSegment = (segment: string) =>
  segment !== "" && segment !== "." && segment !== ".." && !segment.includes("\\");

const isKey = (path: string) => path.split("/").every(isSegment);

export function isActiveContentType(contentType: string): boolean {
  return /html|svg|xml|javascript/i.test(contentType);
}

const isFileName = (name: string) => !name.includes("/") && isSegment(name);

export const filePathSchema = z
  .string()
  .min(1, "File path is required")
  .refine(isKey, "Invalid file path");

export const folderPathSchema = z
  .string()
  .transform((value) => value.replace(/^\/+|\/+$/g, ""))
  .refine((value) => value === "" || isKey(value), "Invalid folder path")
  .transform((value) => (value ? `${value}/` : ""));

const requiredFolderPathSchema = folderPathSchema.refine(Boolean, "Folder path is required");

export const listFilesSchema = z.object({
  folder: folderPathSchema.default(""),
});

export const uploadFilesSchema = z.object({
  file: z.preprocess(
    (value: File | File[]) => (value === undefined ? [] : Array.isArray(value) ? value : [value]),
    z
      .array(z.instanceof(File).refine((file) => isFileName(file.name), "Invalid file name"))
      .min(1, "No file uploaded")
      .max(MAX_UPLOAD_FILES, `At most ${MAX_UPLOAD_FILES} files per upload`),
  ),
  folder: folderPathSchema.default(""),
});

export const downloadFileSchema = z.object({
  filePath: filePathSchema,
});

export const deleteFilesSchema = z.object({
  filePaths: z.array(filePathSchema).min(1, "At least one file path is required"),
});

export const createFolderSchema = z.object({
  folderPath: requiredFolderPathSchema,
});

export const downloadFolderSchema = z.object({
  folderPath: folderPathSchema.default(""),
});

export const deleteFolderSchema = z.object({
  folderPath: requiredFolderPathSchema,
});

export const renameFileSchema = z.object({
  oldPath: filePathSchema,
  newPath: filePathSchema,
});

export const storageContract = defineContract("/storage", {
  list: {
    route: "GET /files",
    query: listFilesSchema,
    returns: json(z.array(fileInfoSchema)),
  },
  upload: {
    route: "POST /files/upload",
    form: uploadFilesSchema,
    returns: json(uploadFilesResultSchema),
  },
  download: { route: "GET /files/download", query: downloadFileSchema, returns: bytes },
  deleteFiles: { route: "DELETE /files", body: deleteFilesSchema, returns: empty },
  rename: {
    route: "PUT /files/rename",
    body: renameFileSchema,
    returns: json(z.object({ newPath: z.string() })),
  },
  createFolder: {
    route: "POST /folders",
    body: createFolderSchema,
    returns: json(z.object({ folderPath: z.string() })),
  },
  downloadFolder: { route: "GET /folders/download", query: downloadFolderSchema, returns: bytes },
  deleteFolder: {
    route: "DELETE /folders/:folderPath{.+}",
    returns: json(z.object({ deletedCount: z.number() })),
  },
});
