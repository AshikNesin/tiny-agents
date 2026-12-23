import { tool } from "../toolkit";
import type { WaitTracker } from "../waiting";
import { describeBrowserError } from "@tiny-agents/sandbox/browser";
import type { BrowserPage } from "./browser-page";
import { ownerTakesOver, takeoverDetails, takeoverParameters } from "./owner-takeover";

export interface BrowserHandoffOptions {
  ownerWaits?: WaitTracker;
  takeoverWaitMs?: number;
}

export function createBrowserHandoffTool(page: BrowserPage, options: BrowserHandoffOptions) {
  return tool({
    name: "browser_handoff",
    label: "Asked you to take over the browser",
    askLabel: "ask you to take over the browser",
    summary: "Pause and ask you to drive the browser (logins, 2FA, CAPTCHAs, payments).",
    policy: { readOnly: true },
    description:
      "Pause and ask the owner to drive the browser in the live view: sign-ins, 2FA, passkeys, " +
      "CAPTCHAs, payments, or final confirmations you should not do yourself. Say clearly what " +
      "they should do. Waits until they hand the browser back, then returns the page they left.",
    parameters: takeoverParameters,
    replay: "safe",
    execute: async (args, api, context) => {
      const end = await ownerTakesOver(api, context, args.reason, {
        tool: "browser_handoff",
        thing: "browser",
        tracker: options.ownerWaits,
        target: () => page.targetOf(api),
        waitMs: options.takeoverWaitMs,
        wait: (target, reason, ms) => page.sessions.requestTakeover(target, reason, ms),
        describe: describeBrowserError,
      });
      if ("result" in end) return end.result;
      const { reason } = end.back;
      return page.read(api, async (turn) => {
        const after = await turn.changes({ otherTab: true });
        return {
          output: [
            {
              type: "text",
              text: `The owner handed the browser back on ${turn.session.url()}.${after}`,
            },
          ],
          details: { ...takeoverDetails("released", reason), url: turn.session.url() },
        };
      });
    },
  });
}
