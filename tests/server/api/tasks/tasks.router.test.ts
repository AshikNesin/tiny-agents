import { describe, expect, it } from "vite-plus/test";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import {
  parseRoute,
  routeRequest,
  type RouteCandidate,
} from "../../../../apps/web/src/server/api/tasks/tasks.router";

const BOTS: RouteCandidate[] = [
  { id: "bot-travel", name: "Travel", description: "Books trips and hotels" },
  { id: "bot-web", name: "Website", description: "Maintains the site", repo: "acme/site" },
];

function caller(reply: string | undefined) {
  const prompts: string[] = [];
  const sideCaller: SideCaller = {
    complete: async (request) => {
      prompts.push(request.user);
      return reply;
    },
  };
  return { sideCaller, prompts };
}

describe("parseRoute", () => {
  it("reads the picked number as a list position", () => {
    expect(parseRoute("2", 3)).toBe(1);
    expect(parseRoute("Bot 3.", 3)).toBe(2);
  });

  it("takes 0, a number past the list and no number as no match", () => {
    expect(parseRoute("0", 3)).toBeUndefined();
    expect(parseRoute("4", 3)).toBeUndefined();
    expect(parseRoute("none of them", 3)).toBeUndefined();
  });
});

describe("routeRequest", () => {
  it("hands the request to the bot the model picked, and shows it every bot's area", async () => {
    const { sideCaller, prompts } = caller("2");
    expect(await routeRequest("Fix the footer link", BOTS, sideCaller)).toBe("bot-web");
    expect(prompts).toEqual([
      "Bots:\n1. Travel: Books trips and hotels.\n" +
        "2. Website: Maintains the site. Works in the repository acme/site.\n\n" +
        "Request:\nFix the footer link",
    ]);
  });

  it("matches nothing when the model says no bot fits or does not answer", async () => {
    expect(await routeRequest("Buy milk", BOTS, caller("0").sideCaller)).toBeUndefined();
    expect(await routeRequest("Buy milk", BOTS, caller(undefined).sideCaller)).toBeUndefined();
  });

  it("does not ask a model when there is no bot to pick or no model to ask", async () => {
    const { sideCaller, prompts } = caller("1");
    expect(await routeRequest("Buy milk", [], sideCaller)).toBeUndefined();
    expect(prompts).toEqual([]);
    expect(await routeRequest("Buy milk", BOTS, undefined)).toBeUndefined();
  });
});
