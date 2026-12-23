import { apiClient } from "@groot/shell/lib/api";
import { backupEndpoints } from "../contract";
import { steppedCall } from "../../../client/lib/vault-api";

export const downloadBackup = steppedCall((input: { headers?: Record<string, string> }) =>
  apiClient.postBlob(backupEndpoints.download.path, input.headers),
);
