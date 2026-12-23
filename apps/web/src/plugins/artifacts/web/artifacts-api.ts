import { artifactEndpoints, artifactFrame, artifactRaw } from "../contract";
import { client, pageUrl } from "../../../client/lib/endpoint-client";

export const ARTIFACT_FRAME_URL = pageUrl(artifactFrame);

export const artifactsApi = client(artifactEndpoints);

export const artifactRawUrl = (botId: string, artifactId: string, seq: number) =>
  pageUrl(artifactRaw, { id: botId, artifactId, seq });
