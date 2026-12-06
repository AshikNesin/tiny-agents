import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { finishedReplyTo } from "../../../../packages/agent/src/replies";
import { definePlugin, type Channel } from "../../../../packages/plugin/src/index";
import { startSettledPipeline } from "../../../../apps/web/src/server/api/bots/bots.settled";
import { startPlugins, type AppPlugin } from "../../../../apps/web/src/server/plugins";
import { closeAppRuntime, openAppRuntime, resetAppTables, seedBot, until } from "../../fixtures";
import { useFreshTestDatabase } from "../../fixtures/test-db";

const cleanup: (() => unknown)[] = [];

beforeEach(async () => {
  await useFreshTestDatabase();
  await resetAppTables();
});
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  await closeAppRuntime();
});

function relayPlugin(replies: string[]): { plugin: AppPlugin; channel: () => Channel } {
  let channel: Channel | undefined;
  const plugin: AppPlugin = definePlugin({
    id: "relay",
    start(host) {
      channel = host.channel;
      return {
        on: {
          "turn.ended": async ({ chat }) => {
            const outcome = finishedReplyTo(await chat(), "relay-1");
            if (outcome.status === "answered") replies.push(outcome.reply.text);
          },
        },
      };
    },
  });
  return { plugin, channel: () => channel! };
}

describe("the plugin channel", () => {
  it("hands a plugin's message to a bot, and the plugin reads the reply when the turn ends", async () => {
    const runtime = await openAppRuntime();
    const bot = await seedBot({ name: "Pocket" });
    const replies: string[] = [];
    const relay = relayPlugin(replies);
    const plugins = startPlugins({ runtime, sideCaller: undefined }, [relay.plugin]);
    const stopSettled = startSettledPipeline(runtime, { listeners: plugins.listeners });
    cleanup.push(() => plugins.stop(), stopSettled);

    const sent = await relay
      .channel()
      .send({ botId: bot.id, requestId: "relay-1", text: "what is on today?" });

    expect(sent).toEqual({ conversationId: Number(bot.conversationId) });
    await until(() => replies.length > 0, "the relayed reply");
    expect(replies).toEqual(["Echo: what is on today?"]);
  });
});
