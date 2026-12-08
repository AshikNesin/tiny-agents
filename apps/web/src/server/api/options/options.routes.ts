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
import { listOptions, saveOption } from "./options";
import {
  isSandboxSetting,
  sandboxSettingViews,
  saveSandboxSetting,
} from "../sandbox/sandbox-settings";
import {
  browserSettingViews,
  isBrowserSetting,
  saveBrowserSetting,
} from "../bots/browser-settings";
import { features, isFeatureName, setFeature } from "./features";
import { pluginBrowserPlaces, pluginIds, pluginSandboxPlaces } from "../../plugins";

const router = routes();

const saveSchema = z.object({ value: z.string().max(10_000) });
const featureSchema = z.object({ on: z.boolean() });

async function restartTools(sandbox: boolean): Promise<void> {
  if (sandbox) {
    closeSandboxConnections();
    resetTerminalService();
  }
  await restartBrowserSessions();
  await restartComputerSessions();
  await reinstallOptionCapabilities();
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

async function applyOption(key: string): Promise<void> {
  if (key.startsWith("pushover")) {
    await notificationService.validate();
    return;
  }
  if (isBrowserSetting(key)) {
    await restartBrowserSessions();
    return;
  }
  if (!isOptionKey(key)) {
    await restartTools(true);
    return;
  }
  if (key.startsWith("browser")) await restartBrowserSessions();
  if (key.startsWith("computer")) await restartComputerSessions();
  await reinstallOptionCapabilities();
}

const allOptions = () => [...listOptions(), ...sandboxSettingViews(), ...browserSettingViews()];

router.on(E.list, (c) => reply(c, { options: allOptions() }));

router.on(E.save, "signedIn", async (c) => {
  const key = c.req.param("key");
  if (!isOptionKey(key) && !isSandboxSetting(key) && !isBrowserSetting(key)) {
    throw Boom.notFound(`No setting named ${key}`);
  }
  const { value } = await parseBody(c, saveSchema);
  if (isOptionKey(key)) saveOption(key, value);
  else if (isBrowserSetting(key)) saveBrowserSetting(key, value);
  else saveSandboxSetting(key, value);
  await applyOption(key);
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
