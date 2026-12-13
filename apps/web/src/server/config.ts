import { defineConfig } from "@groot/core/config";
import { appEnv } from "./env";

export const appConfig = defineConfig(() => ({
  app: { name: "tiny-agents" },
  rateLimits: { auth: { max: appEnv().AUTH_RATE_LIMIT_MAX } },
  passkey: { rpName: appEnv().RP_NAME ?? "Tiny Agents" },
}));
