import type { Capability } from "../capabilities";
import { defineToolkit } from "../toolkit";
import type { VaultBroker } from "../vault";
import type { WaitTracker } from "../waiting";
import { createBrowserHandoffTool } from "./browser-handoff";
import { createBrowserPage, type BrowserPageOptions } from "./browser-page";
import { createBrowserRunTool } from "./browser-run";
import { createBrowserVaultTools } from "./browser-vault";

export {
  closeAllBrowserSessions,
  conversationBrowserTarget,
  createBrowserSessions,
  type BrowserDriver,
  type BrowserSession,
  type BrowserSessions,
  type BrowserSessionsOptions,
  type BrowserTarget,
  type BrowserTransport,
  type BrowserVnc,
  isBlockedPrivateUrl,
} from "@tiny-agents/sandbox/browser";

export interface BrowserToolkitOptions extends BrowserPageOptions {
  vault?: VaultBroker;
  ownerWaits?: WaitTracker;
  takeoverWaitMs?: number;
}

export function createBrowserToolkit(options: BrowserToolkitOptions = {}): Capability {
  const page = createBrowserPage(options);

  return defineToolkit({
    id: "browser",
    name: "Browser",
    description:
      "A real browser the bot drives with Playwright-style scripts, plus human handoff and vault fills.",
    cataloged: true,
    tools: [
      createBrowserRunTool(page),
      createBrowserHandoffTool(page, options),
      ...createBrowserVaultTools(options, page),
    ],
  });
}
