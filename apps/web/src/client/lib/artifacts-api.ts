import { artifactEndpoints, artifactFrame } from "../../shared/api/artifacts";
import { client, pageUrl } from "./endpoint-client";

export const ARTIFACT_FRAME_URL = pageUrl(artifactFrame);

export const artifactsApi = client(artifactEndpoints);
