import {
  createComputerSessions,
  createX11ComputerTransport,
  parseDesktopSize,
  parseExtraPackages,
  type ComputerSessions,
} from "@tiny-agents/sandbox/computer";
import { conversationOwner } from "../bots/bots.owner";
import { serverProfileOf, SHARED_BROWSER_PROFILE } from "./browser.targets";
import { browserPlace } from "./browser.sessions";
import { sandboxConnection, sandboxSetupHint } from "../sandbox/sandbox-host";
import { appEnv, type AppEnv } from "../../env";
import { option } from "../options/options";
import { featureOn } from "../options/features";
import { app } from "../../app-root";

export function computerSetupHint(env: AppEnv = appEnv()): string | undefined {
  if (!featureOn("sandbox"))
    return "Turn on Sandbox in Settings → Sandbox to give bots a computer.";
  if (!featureOn("computer")) return "Turn on Computer in Settings → Sandbox.";
  const sandboxHint = sandboxSetupHint(env);
  if (sandboxHint) return sandboxHint;
  const size = parseDesktopSize(option("computerDesktopSize", env));
  if (size.invalid) {
    return `The desktop size "${size.invalid}" is not WIDTHxHEIGHT between 640x480 and 1920x1200. Change it in Settings → Sandbox (or COMPUTER_DESKTOP_SIZE).`;
  }
  const extra = parseExtraPackages(option("computerExtraPackages", env));
  if (extra.invalid.length > 0) {
    return `The extra packages have entries that aren't package names: ${extra.invalid.join(", ")}. Change them in Settings → Sandbox (or COMPUTER_EXTRA_PACKAGES).`;
  }
  return undefined;
}

export function getComputerSessions(env: AppEnv = appEnv()): ComputerSessions | null {
  const root = app();
  if (root.computerSessions !== undefined) return root.computerSessions;
  if (!featureOn("computer")) return null;
  const connection = sandboxConnection(env);
  if (!connection || computerSetupHint(env)) return (root.computerSessions = null);
  const size = parseDesktopSize(option("computerDesktopSize", env));
  const instance = createComputerSessions({
    transport: createX11ComputerTransport({
      connection,
      extraPackages: parseExtraPackages(option("computerExtraPackages", env)).packages,
      browserProfilesDir: browserPlace(env).sandboxProfilesDir,
    }),
    width: size.width,
    height: size.height,
  });
  root.computerSessions = instance;
  return instance;
}

export async function restartComputerSessions(): Promise<void> {
  const root = app();
  const current = root.computerSessions;
  root.computerSessions = undefined;
  await current?.closeAll();
}

export function setComputerSessionsForTests(fake: ComputerSessions | null | undefined): void {
  app().computerSessions = fake;
}

export function computerProfileForBot(bot: { id: string; browserProfile: string }): string {
  return serverProfileOf(bot);
}

export async function computerProfileForConversation(conversationId: number): Promise<string> {
  const owner = await conversationOwner(conversationId);
  return owner ? serverProfileOf(owner.bot) : SHARED_BROWSER_PROFILE;
}
