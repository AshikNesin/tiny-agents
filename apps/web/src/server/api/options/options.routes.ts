import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { notificationService } from "@groot/core/notification/notification.service";
import { parseBody } from "@groot/core/utils/controller.utils";
import { optionEndpoints as E, type OptionKey } from "../../../shared/api/options";
import { closeSandboxConnections, sandboxPublicKey } from "../sandbox/sandbox-host";
import { resetTerminalService } from "../terminal/terminal.instance";
import { reply, routes } from "../routes";
import { reinstallOptionCapabilities } from "../bots/bots.runtime";
import { restartBrowserSessions } from "../bots/browser.sessions";
import { restartComputerSessions } from "../bots/computer.sessions";
import { isOptionKey, listOptions, saveOption } from "./options";
import { features, isFeatureName, setFeature } from "./features";
import { pluginIds } from "../../plugins";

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

async function applyOption(key: OptionKey): Promise<void> {
  if (key.startsWith("pushover")) {
    await notificationService.validate();
    return;
  }
  if (key.startsWith("sandbox") && key !== "sandboxEgressAllowlist") {
    await restartTools(true);
    return;
  }
  if (key.startsWith("browser")) await restartBrowserSessions();
  if (key.startsWith("computer")) await restartComputerSessions();
  await reinstallOptionCapabilities();
}

router.on(E.list, (c) => reply(c, { options: listOptions() }));

router.on(E.save, "signedIn", async (c) => {
  const key = c.req.param("key");
  if (!isOptionKey(key)) throw Boom.notFound(`No setting named ${key}`);
  const { value } = await parseBody(c, saveSchema);
  saveOption(key, value);
  await applyOption(key);
  return reply(c, { options: listOptions() });
});

router.on(E.features, (c) => reply(c, { features: features(), plugins: pluginIds() }));

router.on(E.saveFeature, "signedIn", async (c) => {
  const name = c.req.param("name");
  if (!isFeatureName(name)) throw Boom.notFound(`No feature named ${name}`);
  const { on } = await parseBody(c, featureSchema);
  setFeature(name, on);
  if (name === "webSearch" || name === "voice") await reinstallOptionCapabilities();
  else await restartTools(name === "sandbox");
  return reply(c, { features: features(), plugins: pluginIds() });
});

router.on(E.sandboxKey, (c) => reply(c, { publicKey: sandboxPublicKey() }));

export default router.hono;
