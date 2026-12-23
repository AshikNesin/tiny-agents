import { errorText } from "@tiny-agents/std";
import type { OwnedPlugin, PluginBuilderStore } from "@tiny-agents/agent";
import type { OwnerPlugin, OwnerPluginFile } from "../../../shared/api/owner-plugins";
import { PAGE_HOST_KEYS } from "../../../shared/plugin-host-keys.gen";
import {
  runIfItLoads,
  ownerPluginHost,
  shippedPluginFiles,
  viewOwnerPlugins,
} from "../../../server/api/owner-plugins/owner-plugins.service";
import { laidOver } from "../../../server/api/owner-plugins/owner-plugins.load";
import { undoOwnerPlugin } from "../../../server/api/owner-plugins/owner-plugins.undo";
import { deleteOwnerPlugin } from "../../../server/api/owner-plugins/owner-plugins.delete";
import { writeOwnerPlugin } from "../../../server/api/owner-plugins/owner-plugins.write";

const STATES: Readonly<Record<OwnerPlugin["status"], string>> = {
  running: "running as written",
  changed:
    "changed on disk; the version before it runs until it is written again or the owner approves it",
  waiting: "not running; the owner switched it off or has not approved it",
  failed: "failed to load",
};

const AS_SHIPPED = "built in; running as shipped";

function owned(plugin: OwnerPlugin, shipped: readonly OwnerPluginFile[] | null): OwnedPlugin {
  if (!shipped) {
    return {
      id: plugin.id,
      state: STATES[plugin.status],
      error: plugin.error,
      files: plugin.files,
      builtIn: false,
    };
  }
  return {
    id: plugin.id,
    state: `built in, with the owner's changes to ${plugin.files.map((file) => file.path).join(", ")}; ${STATES[plugin.status]}`,
    error: plugin.error,
    files: laidOver(shipped, plugin.files),
    builtIn: true,
  };
}

const packagesOnly = (key: string) => !key.startsWith("~/");

export const pluginBuilderStore: PluginBuilderStore = {
  offered: () => PAGE_HOST_KEYS.filter(packagesOnly),
  list: async () => {
    const host = ownerPluginHost();
    const { plugins } = await viewOwnerPlugins(host);
    const builtIn = shippedPluginFiles(host);
    const untouched = [...builtIn].flatMap(([id, files]): OwnedPlugin[] =>
      plugins.some((plugin) => plugin.id === id)
        ? []
        : [{ id, state: AS_SHIPPED, error: null, files, builtIn: true }],
    );
    return [
      ...plugins.map((plugin) => owned(plugin, builtIn.get(plugin.id) ?? null)),
      ...untouched,
    ];
  },
  write: async (id, change) => {
    const host = ownerPluginHost();
    const saved = await writeOwnerPlugin(host, id, change);
    if (saved.status === "refused") return saved;
    if (saved.problems.length > 0) return { ...saved, error: null };
    return { ...saved, error: await runIfItLoads(host, id, "keep") };
  },
  undo: (id) => undoOwnerPlugin(ownerPluginHost(), id),
  delete: async (id) => {
    try {
      await deleteOwnerPlugin(ownerPluginHost(), id);
      return { status: "deleted" };
    } catch (error) {
      return { status: "refused", reason: errorText(error) };
    }
  },
};
