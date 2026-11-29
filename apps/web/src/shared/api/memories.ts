import type { MemoryStatus } from "../machines/memory";
import type { Deleted } from "./common";
import { endpoint } from "./endpoint";

export type MemoryCategory = "preference" | "fact" | "goal" | "habit";

export type MemorySource = "capture" | "manual";

export interface MemoryRecord {
  id: string;
  botId: string;
  text: string;
  category: MemoryCategory;
  status: MemoryStatus;
  source: MemorySource;
  until: string | null;
  supersededById: string | null;
  supersededAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryList {
  memories: MemoryRecord[];
}

export interface MemoryResult {
  memory: MemoryRecord;
}

export interface MemoryCreateBody {
  text: string;
  category: MemoryCategory;
  until?: string | null;
}

export interface MemoryUpdateBody {
  text?: string;
  category?: MemoryCategory;
  until?: string | null;
  restore?: boolean;
}

export interface MemoryListQuery {
  includeArchived?: boolean;
}

export const memoryEndpoints = {
  list: endpoint<MemoryList, undefined, MemoryListQuery>()("get", "/bots/:id/memories"),
  create: endpoint<MemoryResult, MemoryCreateBody>()("post", "/bots/:id/memories"),
  update: endpoint<MemoryResult, MemoryUpdateBody>()("patch", "/memories/:id"),
  remove: endpoint<Deleted>()("delete", "/memories/:id"),
};
