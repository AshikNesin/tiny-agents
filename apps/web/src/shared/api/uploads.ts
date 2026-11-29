import type { AttachmentContent, AttachmentEntry, AttachmentRef } from "@tiny-agents/agent";
import type { ExtractStatus } from "../machines/extraction";
import type { Deleted } from "./common";
import { endpoint, page } from "./endpoint";

export interface StoredUpload {
  ref: AttachmentRef;
}

export interface UploadMeta {
  format: Format;
  pages?: number;
  sheets?: number;
  lines?: number;
  entries?: number;
  chars: number;
  truncated?: boolean;
  title?: string;
  author?: string;
  valid?: boolean;
  imagePages?: number;
  suspicious?: string;
}

export interface UploadStatus {
  ref: AttachmentRef;
  status: ExtractStatus;
  error?: string;
  meta?: UploadMeta;
}

type Format = AttachmentContent["format"];

export type UploadText =
  | { status: "ready"; format: Format; page: number; pages: number; label: string; text: string }
  | {
      status: "ready";
      format: Format;
      sheets: { name: string; hidden: boolean }[];
      sheet: number;
      rows: string[][];
      totalRows: number;
    }
  | { status: "ready"; format: Format; entries: AttachmentEntry[] }
  | { status: Exclude<ExtractStatus, "ready">; error?: string };

export interface UploadTextQuery {
  page?: number;
  sheet?: number;
}

export const uploadEndpoints = {
  upload: endpoint<StoredUpload, FormData>()("post", "/uploads"),
  status: endpoint<UploadStatus>()("get", "/uploads/:id"),
  text: endpoint<UploadText, undefined, UploadTextQuery>()("get", "/uploads/:id/text"),
  remove: endpoint<Deleted>()("delete", "/uploads/:id"),
};

export const uploadContent = page("/uploads/:id/content");
