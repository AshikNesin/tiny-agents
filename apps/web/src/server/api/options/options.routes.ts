import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { notificationService } from "@groot/core/notification/notification.service";
import { parseBody } from "@groot/core/utils/controller.utils";
import { optionEndpoints as E, type BrowserPlaceView } from "../../../shared/api/options";
import { closeSandboxConnections, sandboxPublicKey } from "../sandbox/sandbox-host";
import { reply, routes } from "../routes";
import { reinstallOptionCapabilities } from "../bots/bots.runtime";
import { restartBrowserSessions } from "../live/browser.sessions";
import { restartComputerSessions } from "../live/computer.sessions";
import { listOptions, saveSetting, type Restart } from "./options";
import { placeSettingViews, settingDef } from "./place-settings";
import { checkT3Code } from "../../../core-plugins/t3code/server/public";
import { featureRestarts, features, featureSwitches, isFeatureName, setFeature } from "./features";
import { pluginIds } from "../../plugins";
import type { AppBrowserPlace } from "../live/browser-place";
import { botBrowserPlaces, browserPlaces } from "../live/browser-places";
import { sandboxPlaces } from "../sandbox/sandbox-places";

const router = routes();

const saveSchema = z.object({ value: z.string().max(10_000) });
const featureSchema = z.object({ on: z.boolean() });

const RESTART: Record<Restart, () => Promise<unknown> | void> = {
  notifications: () => notificationService.validate(),
  sandbox: closeSandboxConnections,
  browser: restartBrowserSessions,
  computer: restartComputerSessions,
  capabilities: reinstallOptionCapabilities,
  t3code: checkT3Code,
};

async function restart(what: readonly Restart[]): Promise<void> {
  for (const step of what) await RESTART[step]();
}

const browserPlaceView = ({ id, label, note }: AppBrowserPlace): BrowserPlaceView => ({
  id,
  label,
  note: note ?? null,
});

function featuresData() {
  return {
    features: features(),
    switches: featureSwitches(),
    plugins: pluginIds(),
    sandboxPlaces: sandboxPlaces().map(({ id, label, note, inSettings }) => ({
      id,
      label,
      note: note ?? null,
      inSettings,
    })),
    browserPlaces: browserPlaces().map(browserPlaceView),
    botBrowserPlaces: botBrowserPlaces().map(browserPlaceView),
  };
}

const allOptions = () => [...listOptions(), ...placeSettingViews()];

router.on(E.list, (c) => reply(c, { options: allOptions() }));

router.on(E.save, "signedIn", async (c) => {
  const key = c.req.param("key");
  const setting = settingDef(key);
  if (!setting) throw Boom.notFound(`No setting named ${key}`);
  const { value } = await parseBody(c, saveSchema);
  saveSetting(key, setting.def, value);
  await restart(setting.restarts);
  return reply(c, { options: allOptions() });
});

router.on(E.features, (c) => reply(c, featuresData()));

router.on(E.saveFeature, "signedIn", async (c) => {
  const name = c.req.param("name");
  if (!isFeatureName(name)) throw Boom.notFound(`No feature named ${name}`);
  const { on } = await parseBody(c, featureSchema);
  setFeature(name, on);
  await restart(featureRestarts(name));
  return reply(c, featuresData());
});

router.on(E.sandboxKey, (c) => reply(c, { publicKey: sandboxPublicKey() }));

export default router.hono;
