import { oneLine } from "@tiny-agents/std";
import { Type } from "typebox";
import type { JsonObject } from "@earendil-works/pi-durable";
import { tool } from "../toolkit";
import { refuseUnattended, unattendedOnce, type WaitTracker } from "../waiting";
import { describeBrowserError } from "@tiny-agents/sandbox/browser";
import type { BrowserPage } from "./browser-page";
import { fail } from "./result";

export interface BrowserHandoffOptions {
  ownerWaits?: WaitTracker;
  takeoverWaitMs?: number;
}

export function createBrowserHandoffTool(page: BrowserPage, options: BrowserHandoffOptions) {
  const takeoverWaitMs = options.takeoverWaitMs ?? 15 * 60_000;
  const tracker = options.ownerWaits;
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
    parameters: Type.Object({
      reason: Type.String({
        minLength: 1,
        maxLength: 300,
        description: "What the owner should do",
      }),
    }),
    replay: "safe",
    execute: async (args, api, context) => {
      if (await unattendedOnce(api, context, "browser:unattended")) {
        return refuseUnattended(
          "Nobody can take over the browser here: this is a scheduled routine run. Finish without it and say what was needed.",
        );
      }
      const conversation = Number(api.conversationId);
      const task = Number(api.taskId);
      const target = await page.targetOf(api);
      const reason = oneLine(args.reason);
      await api.details({ takeover: { status: "pending", reason } } as JsonObject, context);
      tracker?.add(conversation, task, {
        tool: "browser_handoff",
        preview: reason,
      });
      let outcome: "released" | "timeout";
      try {
        outcome = await page.sessions.requestTakeover(target, reason, takeoverWaitMs);
      } catch (error) {
        return fail(describeBrowserError(error));
      } finally {
        tracker?.remove(conversation, task);
      }
      if (outcome === "timeout") {
        return {
          output: [
            {
              type: "text",
              text: "The owner has not handed the browser back yet. Tell them what you need and stop here.",
            },
          ],
          isError: true,
          details: { takeover: { status: "expired", reason } },
        };
      }
      return page.read(api, async (turn) => {
        const after = await turn.changes({ otherTab: true });
        return {
          output: [
            {
              type: "text",
              text: `The owner handed the browser back on ${turn.session.url()}.${after}`,
            },
          ],
          details: { takeover: { status: "released", reason }, url: turn.session.url() },
        };
      });
    },
  });
}
