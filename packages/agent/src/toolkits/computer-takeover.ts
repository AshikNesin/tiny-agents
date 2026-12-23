import { tool } from "../toolkit";
import type { Frame } from "@tiny-agents/sandbox/computer";
import type { ComputerDesktop, ComputerToolkitOptions } from "./computer-desktop";
import { ownerTakesOver, takeoverDetails, takeoverParameters } from "./owner-takeover";

export function takeoverTool(desktop: ComputerDesktop, options: ComputerToolkitOptions) {
  const { sessions, profileOf, unavailable, describe, frameBlocks } = desktop;
  return tool({
    name: "computer_request_takeover",
    label: "Asked you to take over the computer",
    askLabel: "ask you to take over the computer",
    summary: "Pause and ask you to drive the computer (logins, 2FA, payments).",
    policy: { readOnly: true },
    description:
      "Pause and ask the owner to drive the computer: sign-ins, 2FA, CAPTCHAs, payments, or anything you " +
      "should not do yourself. Say what they should do. This waits until they hand the computer back, " +
      "then returns a screenshot of what they left.",
    parameters: takeoverParameters,
    replay: "safe",
    execute: async (args, api, context) => {
      if (!sessions) return unavailable();
      const conversation = Number(api.conversationId);
      const end = await ownerTakesOver(api, context, args.reason, {
        tool: "computer_request_takeover",
        thing: "computer",
        tracker: options.ownerWaits,
        target: () => profileOf(conversation),
        waitMs: options.takeoverWaitMs,
        wait: (profile, reason, ms) => sessions.requestTakeover(profile, reason, ms),
        describe,
      });
      if ("result" in end) return end.result;
      const { target: profile, reason } = end.back;
      const live = sessions.get(profile);
      let shot: Frame | undefined;
      let shotProblem: string | undefined;
      try {
        shot = await live?.desktop.capture();
      } catch (error) {
        shotProblem = describe(error);
      }
      return {
        output: [
          {
            type: "text",
            text: shot
              ? "The owner handed the computer back. This is what they left:"
              : `The owner handed the computer back. ${shotProblem ? `The screenshot of what they left failed: ${shotProblem}` : "The desktop is not running, so there is no screenshot of what they left."}`,
          },
          ...(shot ? frameBlocks(conversation, shot, "send") : []),
        ],
        details: {
          ...takeoverDetails("released", reason),
          ...(shot ? { screenshot: true } : {}),
        },
      };
    },
  });
}
