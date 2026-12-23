import type { Jsonified } from "../../shared/json";
import type { Deleted } from "../../shared/api/common";
import { endpoint } from "../../shared/api/endpoint";

export interface SkillFile {
  path: string;
  content: string;
}

export interface SkillData {
  id: string;
  name: string;
  description: string;
  body: string;
  files: SkillFile[];
  source: string;
  sourceUrl: string | null;
  allBots: boolean;
  botIds: string[];
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

export type Skill = Jsonified<SkillData>;

export type SkillRevisionSource = "user" | "tool" | "restore" | "migration";

export interface SkillRevisionData {
  id: string;
  revision: number;
  source: SkillRevisionSource;
  botId: string | null;
  reason: string;
  description: string;
  body: string;
  createdAt: Date;
}

export type SkillRevision = Jsonified<SkillRevisionData>;

export type SkillSummary = Pick<Skill, "id" | "name" | "description" | "allBots">;

export interface ParsedSkill {
  name: string;
  description: string;
  body: string;
  files: SkillFile[];
  sourceUrl?: string;
  warnings: string[];
}

export type SkillPreview = ParsedSkill & { exists: boolean };

export type SkillPreviewBody =
  | { source: "paste"; content: string }
  | { source: "github"; url: string };

export interface SkillCreateBody {
  name: string;
  description: string;
  body?: string;
  files?: SkillFile[];
  source?: "manual" | "url";
  sourceUrl?: string;
  allBots?: boolean;
  botIds?: string[];
}

export interface SkillUpdateBody {
  name?: string;
  description?: string;
  body?: string;
  revision?: number;
  allBots?: boolean;
  botIds?: string[];
}

export const skillEndpoints = {
  list: endpoint<Skill[]>()("get", "/skills"),
  preview: endpoint<SkillPreview, SkillPreviewBody>()("post", "/skills/preview"),
  create: endpoint<Skill, SkillCreateBody>()("post", "/skills"),
  get: endpoint<Skill>()("get", "/skills/:id"),
  update: endpoint<Skill, SkillUpdateBody>()("patch", "/skills/:id"),
  remove: endpoint<Deleted>()("delete", "/skills/:id"),
  revisions: endpoint<SkillRevision[]>()("get", "/skills/:id/revisions"),
  restore: endpoint<Skill>()("post", "/skills/:id/revisions/:revision/restore"),
};
