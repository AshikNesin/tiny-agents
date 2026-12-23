import { realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { Boom } from "@groot/core/errors";
import { pluginToolName } from "@tiny-agents/agent";
import { errorText } from "@tiny-agents/std";
import { app } from "../../app-root";
import { pluginIds } from "../../plugins";
import { forgetAllowedTools } from "../bots/tool-permissions";
import { clearOwnerPluginStore } from "./owner-plugins.data";
import { forgetVersions } from "./owner-plugins.history";
import { isOwnerPluginId, scanOwnerPlugins } from "./owner-plugins.scan";
import { giveToolsToBots, type OwnerPluginHost } from "./owner-plugins.service";
import { switchOffOwnerPlugin } from "./owner-plugins.store";
import { isLink } from "./owner-plugins.write";

function deletableFolder(host: OwnerPluginHost, id: string): string {
  if (!isOwnerPluginId(id)) {
    throw Boom.badRequest(
      "A plugin's name is lowercase letters, digits and dashes, starting with a letter.",
    );
  }
  if (pluginIds().includes(id)) {
    throw Boom.forbidden(
      `"${id}" is built in, so it cannot be deleted. Switch off the owner's changes to it to bring the shipped version back.`,
    );
  }
  const folder = path.join(host.dir, id);
  if (isLink(folder)) {
    throw Boom.conflict(
      `The folder of "${id}" is a symbolic link, so nothing was deleted. Remove the link by hand.`,
    );
  }
  if (!scanOwnerPlugins(host.dir).some((plugin) => plugin.id === id)) {
    throw Boom.notFound(`No plugin folder is called "${id}"`);
  }
  if (path.dirname(realpathSync(folder)) !== realpathSync(host.dir)) {
    throw Boom.conflict(`"${id}" is not directly inside the plugins folder; nothing was deleted.`);
  }
  return folder;
}

async function forgetItsAllowedTools(id: string): Promise<void> {
  const live = new Set(
    (app().runtime?.listCapabilities() ?? []).flatMap((capability) =>
      capability.tools.map((tool) => tool.name),
    ),
  );
  const prefix = pluginToolName(id, "");
  await forgetAllowedTools((tool) => tool.startsWith(prefix) && !live.has(tool));
}

export async function deleteOwnerPlugin(host: OwnerPluginHost, id: string): Promise<void> {
  const folder = deletableFolder(host, id);
  const running = app().ownerPlugins;
  try {
    running.get(id)?.stop();
  } catch (error) {
    throw Boom.conflict(
      `The plugin "${id}" could not be stopped, so nothing was deleted: ${errorText(error)}`,
    );
  }
  running.delete(id);
  switchOffOwnerPlugin(id);
  giveToolsToBots();
  try {
    rmSync(folder, { recursive: true });
  } catch (error) {
    throw Boom.conflict(
      `The plugin "${id}" is switched off, but its folder could not be removed completely: ${errorText(error)}`,
    );
  }
  clearOwnerPluginStore(id);
  forgetVersions(id);
  await forgetItsAllowedTools(id);
}
