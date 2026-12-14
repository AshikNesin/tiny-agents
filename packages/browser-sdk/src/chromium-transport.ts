import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { launchChromium, type ChromiumLaunchOptions } from "./local";
import { browserProfileName, type BrowserTransport, type OpenBrowserOptions } from "./session";

export interface ChromiumTransportOptions extends ChromiumLaunchOptions {
  profilesDir: string;
}

export function createChromiumTransport(options: ChromiumTransportOptions): BrowserTransport {
  const root = options.profilesDir.replace(/\/+$/, "");
  const dirOf = (profile: string) => join(root, browserProfileName(profile));
  const openBrowser = async (profile: string, open: OpenBrowserOptions) => {
    const dir = dirOf(profile);
    mkdirSync(dir, { recursive: true });
    return launchChromium(dir, open, options);
  };
  return Object.assign(openBrowser, {
    wipe: async (profile: string) => rm(dirOf(profile), { recursive: true, force: true }),
  });
}
