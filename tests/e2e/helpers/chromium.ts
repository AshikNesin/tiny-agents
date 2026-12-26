import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";

export function chromiumPath(): string | undefined {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  if (explicit) return explicit;
  const preinstalled = "/opt/pw-browsers/chromium";
  if (!existsSync(chromium.executablePath()) && existsSync(preinstalled)) return preinstalled;
  return undefined;
}
