import { apiClient } from "@groot/shell/lib/api";
import type { CodeListEvent, CodeThreadEvent } from "@tiny-agents/code/contracts";
import { codeAsset, codeEndpoints } from "../../../shared/api/code";
import { fillPath } from "../../../shared/api/endpoint";
import { client, pageUrl } from "../endpoint-client";

export type * from "@tiny-agents/code/contracts";
export type { CodeListEvent, CodeThreadEvent };
export type { HarnessInfo } from "../../../shared/api/code";

const thread = (id: string) => `/api/v1/code/threads/${encodeURIComponent(id)}`;

const { upload: uploadRoute, ...calls } = codeEndpoints;

export const codeApi = client(calls);

export const codeStreams = {
  events: () => "/api/v1/code/events",
  threadEvents: (id: string) => `${thread(id)}/events`,
  threadChanges: (id: string) => `${thread(id)}/changes`,
};

export function assetUrl(instance: string, ref: string): string {
  return `${pageUrl(codeAsset, { instance })}?ref=${encodeURIComponent(ref)}`;
}

export async function uploadFile(instance: string, file: File): Promise<string> {
  const response = await fetch(
    `${apiClient.url(fillPath(uploadRoute.path, { instance }))}?filename=${encodeURIComponent(file.name || "pasted")}`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": file.type || "application/octet-stream" },
      body: file,
    },
  );
  const envelope = (await response.json().catch(uploadReplyUnreadable(response.status))) as {
    data?: { ref?: string };
    error?: { message?: string };
  };
  if (!response.ok || !envelope.data?.ref) {
    throw new Error(envelope.error?.message ?? `Upload failed (${response.status})`);
  }
  return envelope.data.ref;
}

const uploadReplyUnreadable =
  (status: number) =>
  (cause: unknown): never => {
    throw new Error(`Upload failed (${status})`, { cause });
  };

export function threadPath(id: string): string {
  return `/code/t/${encodeURIComponent(id)}`;
}

export function projectChatPath(projectId: string): string {
  return `/code/p/${encodeURIComponent(projectId)}`;
}

export function shortPath(path: string | null | undefined): string {
  if (!path) return "";
  const parts = path.split("/").filter(Boolean);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}
