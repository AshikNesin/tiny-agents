import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { app } from "../../app-root";
import { appEnv } from "../../env";
import { createTelegramBridge, telegramConfig } from "./telegram.bridge";
import telegramRoutes from "./telegram.routes";

export const telegramPlugin: AppPlugin = definePlugin({
  id: "telegram",
  surface: { open: telegramRoutes },
  start({ channel }) {
    const config = telegramConfig(appEnv());
    if (!config) return;
    const bridge = createTelegramBridge(config, channel);
    app().telegram = bridge;
    return {
      on: { "turn.ended": (turn) => bridge.turnEnded(turn) },
      stop() {
        if (app().telegram === bridge) app().telegram = undefined;
      },
    };
  },
});
