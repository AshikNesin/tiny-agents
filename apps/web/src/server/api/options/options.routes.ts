import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { notificationService } from "@groot/core/notification/notification.service";
import { parseBody } from "@groot/core/utils/controller.utils";
import { optionEndpoints as E, isOptionKey } from "../../../shared/api/options";
import { closeSandboxConnections, sandboxPublicKey } from "../sandbox/sandbox-host";
import { resetTerminalService } from "../terminal/terminal.instance";
import { reply, routes } from "../routes";
import { reinstallOptionCapabilities } from "../bots/bots.runtime";
import { restartBrowserSessions } from "../bots/browser.sessions";
import { restartComputerSessions } from "../bots/computer.sessions";
import { listOptions, optionRestarts, saveOption, type Restart } from "./options";
import { placeSettingRestarts, placeSettingViews, savePlaceSetting } from "./place-settings";
import { features, isFeatureName, setFeature } from "./features";
import { pluginBrowserPlaces, pluginIds, pluginSandboxPlaces } from "../../plugins";

const router = routes();

const saveSchema = z.object({ value: z.string().max(10_000) });
const featureSchema = z.object({ on: z.boolean() });

const RESTART: Record<Restart, () => Promise<unknown> | void> = {
  notifications: () => notificationService.validate(),
  sandbox: () => {
    closeSandboxConnections();
    resetTerminalService();
  },
  browser: restartBrowserSessions,
  computer: restartComputerSessions,
  capabilities: reinstallOptionCapabilities,
};

async function restart(what: readonly Restart[]): Promise<void> {
  for (const step of what) await RESTART[step]();
}

async function restartTools(sandbox: boolean): Promise<void> {
  await restart([...(sandbox ? ["sandbox" as const] : []), "browser", "computer", "capabilities"]);
}

function featuresData() {
  return {
    features: features(),
    plugins: pluginIds(),
    sandboxPlaces: pluginSandboxPlaces().map(({ id, label, note, inSettings }) => ({
      id,
      label,
      note: note ?? null,
      inSettings,
    })),
    browserPlaces: pluginBrowserPlaces().map(({ id, label, note }) => ({
      id,
      label,
      note: note ?? null,
    })),
  };
}

const allOptions = () => [...listOptions(), ...placeSettingViews()];

router.on(E.list, (c) => reply(c, { options: allOptions() }));

router.on(E.save, "signedIn", async (c) => {
  const key = c.req.param("key");
  const restarts = isOptionKey(key) ? optionRestarts(key) : placeSettingRestarts(key);
  if (!restarts) throw Boom.notFound(`No setting named ${key}`);
  const { value } = await parseBody(c, saveSchema);
  if (isOptionKey(key)) saveOption(key, value);
  else savePlaceSetting(key, value);
  await restart(restarts);
  return reply(c, { options: allOptions() });
});

router.on(E.features, (c) => reply(c, featuresData()));

router.on(E.saveFeature, "signedIn", async (c) => {
  const name = c.req.param("name");
  if (!isFeatureName(name)) throw Boom.notFound(`No feature named ${name}`);
  const { on } = await parseBody(c, featureSchema);
  setFeature(name, on);
  if (name === "webSearch" || name === "voice") await reinstallOptionCapabilities();
  else await restartTools(name === "sandbox");
  return reply(c, featuresData());
});

router.on(E.sandboxKey, (c) => reply(c, { publicKey: sandboxPublicKey() }));

export default router.hono;
