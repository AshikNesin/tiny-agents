import { rmSync } from "node:fs";
import path from "node:path";
import type { OwnerPluginFile } from "../../../shared/api/owner-plugins";
import { dropLatestVersion, earlierVersions } from "./owner-plugins.history";
import { isOwnerPluginId, scanOwnerPlugins } from "./owner-plugins.scan";
import { refreshOwnerPlugins, runIfItLoads, type OwnerPluginHost } from "./owner-plugins.service";
import { approvedOwnerPlugins, switchOffOwnerPlugin } from "./owner-plugins.store";
import { isLink, writeOwnerPlugin } from "./owner-plugins.write";

export type OwnerPluginUndo =
  | { status: "undone"; back: "running" | "earlier" | "shipped"; error: string | null }
  | { status: "refused"; reason: string };

async function put(
  host: OwnerPluginHost,
  id: string,
  now: readonly OwnerPluginFile[],
  wanted: readonly OwnerPluginFile[],
): Promise<string | null> {
  const kept = new Set(wanted.map((file) => file.path));
  const remove = now.map((file) => file.path).filter((file) => !kept.has(file));
  if (wanted.length === 0 && remove.length === 0) return null;
  const saved = await writeOwnerPlugin(host, id, { files: wanted, remove });
  if (saved.status === "refused") return saved.reason;
  return null;
}

export async function undoOwnerPlugin(host: OwnerPluginHost, id: string): Promise<OwnerPluginUndo> {
  if (!isOwnerPluginId(id)) return { status: "refused", reason: `No plugin is called "${id}".` };
  const now = scanOwnerPlugins(host.dir).find((plugin) => plugin.id === id);
  const approval = approvedOwnerPlugins()[id];
  if (now && approval?.files && approval.hash !== now.hash) {
    const reason = await put(host, id, now.files, approval.files);
    if (reason !== null) return { status: "refused", reason };
    return { status: "undone", back: "running", error: await runIfItLoads(host, id, "drop") };
  }
  const earlier = earlierVersions(id).at(-1);
  if (!earlier) {
    return {
      status: "refused",
      reason: `The plugin "${id}" has no earlier version to go back to.`,
    };
  }
  const reason = await put(host, id, now?.files ?? [], earlier);
  if (reason !== null) return { status: "refused", reason };
  if (earlier.length > 0) {
    const error = await runIfItLoads(host, id, "drop");
    if (error === null) dropLatestVersion(id);
    return { status: "undone", back: "earlier", error };
  }
  const folder = path.join(host.dir, id);
  if (isLink(folder)) {
    return {
      status: "refused",
      reason: `The folder of "${id}" is a symbolic link, so nothing was undone.`,
    };
  }
  rmSync(folder, { recursive: true, force: true });
  switchOffOwnerPlugin(id);
  dropLatestVersion(id);
  await refreshOwnerPlugins(host);
  return { status: "undone", back: "shipped", error: null };
}
