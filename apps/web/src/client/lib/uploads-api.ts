import { uploadContent, uploadEndpoints } from "../../shared/api/uploads";
import { client, pageUrl } from "./endpoint-client";

export const uploadsApi = client(uploadEndpoints);

export const uploadUrl = (uploadId: string) => pageUrl(uploadContent, { id: uploadId });
