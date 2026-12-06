import { claudeCodeHarness } from "@tiny-agents/agent/claude-worker";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { sharedClaudeWorkerLocator } from "../sandbox/claude-worker";
import claudeCodeRoutes from "./claude-code.routes";

export const claudeCodePlugin: AppPlugin = definePlugin({
  id: "claude-code",
  harnesses: ({ env }) => {
    const worker = sharedClaudeWorkerLocator(env);
    return [claudeCodeHarness(worker ? { worker } : {})];
  },
  surface: { routes: claudeCodeRoutes },
  start({ runtime }) {
    if (runtime.catalog.claudePlan()?.enabled) sharedClaudeWorkerLocator()?.prepare();
  },
});
