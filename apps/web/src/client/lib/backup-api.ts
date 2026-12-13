import { apiClient } from "@groot/shell/lib/api";
import { backupEndpoints } from "../../shared/api/backup";
import { steppedCall } from "./vault-api";

export const downloadBackup = steppedCall((input: { headers?: Record<string, string> }) =>
  apiClient.postBlob(backupEndpoints.download.path, input.headers),
);
