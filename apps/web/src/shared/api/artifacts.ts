import type { ArtifactKind } from "@tiny-agents/agent";
import { endpoint, page } from "./endpoint";

export type { ArtifactKind };

export type ArtifactVersionOp = "create" | "edit" | "rewrite" | "restore";

interface ArtifactVersionSummary {
  seq: number;
  op: ArtifactVersionOp;
  title: string;
  author: "bot" | "owner";
  createdAt: string;
}

export interface ArtifactDetail {
  id: string;
  botId: string;
  slug: string;
  title: string;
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

const artifact = "/bots/:id/artifacts/:artifactId";

export const artifactEndpoints = {
  detail: endpoint<ArtifactDetail>()("get", artifact),
  version: endpoint<ArtifactVersion>()("get", `${artifact}/versions/:seq`),
  restore: endpoint<ArtifactDetail, ArtifactRestoreBody>()("post", `${artifact}/restore`),
};

export const artifactFrame = page("/artifact-frame");

export const ARTIFACT_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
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
