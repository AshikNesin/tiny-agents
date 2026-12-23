import type { Deleted } from "../../shared/api/common";
import { endpoint } from "../../shared/api/endpoint";

export type MemoryPageScope = "owner" | "bot";

export type MemoryRevisionSource = "user" | "tool" | "capture" | "dream" | "undo" | "migration";

export interface MemoryPageRecord {
  id: string;
  scope: MemoryPageScope;
  botId: string | null;
  path: string;
  summary: string;
  content: string;
  revision: number;
  lastSource: MemoryRevisionSource;
  charCount: number;
  charLimit: number;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryRevisionRecord {
  id: string;
  pageId: string;
  revision: number;
  source: MemoryRevisionSource;
  reason: string;
  previousContent: string;
  content: string;
  previousSummary: string;
  summary: string;
  createdAt: string;
}

interface MemoryPageLimits {
  userMd: number;
  memoryMd: number;
  topicMd: number;
  topicIndex: number;
  summaryMax: number;
}

export interface MemoryPagesResponse {
  ownerPages: MemoryPageRecord[];
  botPages: Record<string, MemoryPageRecord[]>;
  limits: MemoryPageLimits;
}

export interface MemoryPageSaveBody {
  scope: MemoryPageScope;
  botId?: string | null;
  path: string;
  content: string;
  summary?: string;
  expectedRevision?: number;
  reason?: string;
}

export interface MemoryPageSaveResult {
  page: MemoryPageRecord;
  redacted: boolean;
}

export interface MemoryPageRevisionsResponse {
  revisions: MemoryRevisionRecord[];
}

export interface MemoryDreamResult {
  changed: number;
  paths: string[];
  skippedReason?: string;
}

export interface MemoryExportResponse {
  markdown: string;
  pageCount: number;
  exportedAt: string;
}

export const memoryEndpoints = {
  listPages: endpoint<MemoryPagesResponse>()("get", "/memory/pages"),
  savePage: endpoint<MemoryPageSaveResult, MemoryPageSaveBody>()("put", "/memory/pages"),
  deletePage: endpoint<Deleted>()("delete", "/memory/pages/:id"),
  listRevisions: endpoint<MemoryPageRevisionsResponse>()("get", "/memory/pages/:id/revisions"),
  undoPage: endpoint<MemoryPageSaveResult>()("post", "/memory/pages/:id/undo"),
  dreamBot: endpoint<MemoryDreamResult>()("post", "/memory/bots/:id/dream"),
  exportAll: endpoint<MemoryExportResponse>()("get", "/memory/export"),
};
