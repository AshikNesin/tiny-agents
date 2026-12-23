import type { ArtifactKind } from "@tiny-agents/agent";
import { endpoint, page } from "../../shared/api/endpoint";

export type { ArtifactKind };

export type ArtifactVersionOp = "create" | "edit" | "rewrite" | "restore";

interface ArtifactVersionSummary {
  seq: number;
  op: ArtifactVersionOp;
  title: string;
  author: "bot" | "owner";
  createdAt: string;
}

export interface ArtifactListItem {
  id: string;
  botId: string;
  botName: string;
  slug: string;
  title: string;
  name: string;
  kind: ArtifactKind;
  headSeq: number;
  preview: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactDetail {
  id: string;
  botId: string;
  slug: string;
  title: string;
  name: string;
  kind: ArtifactKind;
  language: string | null;
  headSeq: number;
  createdAt: string;
  updatedAt: string;
  versions: ArtifactVersionSummary[];
}

export interface ArtifactVersion {
  seq: number;
  op: ArtifactVersionOp;
  title: string;
  content: string;
  createdAt: string;
}

export interface ArtifactRestoreBody {
  seq: number;
}

export interface ArtifactSaveBody {
  baseSeq: number;
  content: string;
}

const artifact = "/bots/:id/artifacts/:artifactId";

export const artifactEndpoints = {
  list: endpoint<ArtifactListItem[]>()("get", "/artifacts"),
  detail: endpoint<ArtifactDetail>()("get", artifact),
  version: endpoint<ArtifactVersion>()("get", `${artifact}/versions/:seq`),
  restore: endpoint<ArtifactDetail, ArtifactRestoreBody>()("post", `${artifact}/restore`),
  save: endpoint<ArtifactDetail, ArtifactSaveBody>()("post", `${artifact}/versions`),
};

export const artifactRaw = page(`${artifact}/versions/:seq/raw`);

export const artifactFrame = page("/artifact-frame");

export const artifactLib = page("/artifact-lib/:file");

export const ARTIFACT_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'self'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
];
