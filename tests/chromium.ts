import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

const installed = (paths: string[]) => paths.find((path) => path && existsSync(path));

export const openChromiumPath = installed([
  chromium.executablePath(),
  "/opt/pw-browsers/chromium",
  "/usr/bin/chromium",
]);

export const chromiumPath = openChromiumPath ?? installed(["/usr/bin/google-chrome"]);
