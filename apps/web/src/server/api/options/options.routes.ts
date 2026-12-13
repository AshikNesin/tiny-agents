import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { notificationService } from "@groot/core/notification/notification.service";
import { parseBody } from "@groot/core/utils/controller.utils";
import { optionEndpoints as E } from "../../../shared/api/options";
import { closeSandboxConnections, sandboxPublicKey } from "../sandbox/sandbox-host";
import { reply, routes } from "../routes";
import { reinstallOptionCapabilities } from "../bots/bots.runtime";
import { restartBrowserSessions } from "../bots/browser.sessions";
import { restartComputerSessions } from "../bots/computer.sessions";
import { listOptions, saveSetting, type Restart } from "./options";
import { placeSettingViews, settingDef } from "./place-settings";
import { checkCodeWorkers, workerSettingViews } from "./worker-settings";
import { featureRestarts, features, featureSwitches, isFeatureName, setFeature } from "./features";
import { pluginBrowserPlaces, pluginIds, pluginSandboxPlaces } from "../../plugins";

const router = routes();

const saveSchema = z.object({ value: z.string().max(10_000) });
const featureSchema = z.object({ on: z.boolean() });

const RESTART: Record<Restart, () => Promise<unknown> | void> = {
  notifications: () => notificationService.validate(),
  sandbox: closeSandboxConnections,
  browser: restartBrowserSessions,
  computer: restartComputerSessions,
  capabilities: reinstallOptionCapabilities,
  codeWorkers: checkCodeWorkers,
};

async function restart(what: readonly Restart[]): Promise<void> {
  for (const step of what) await RESTART[step]();
}

function featuresData() {
  return {
    features: features(),
    switches: featureSwitches(),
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

const allOptions = () => [...listOptions(), ...placeSettingViews(), ...workerSettingViews()];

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
