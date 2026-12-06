import {
  claudeCodeHarness,
  claudeLoginShellLine,
  discoverClaudePlan,
  listClaudeCodeModels,
} from "@tiny-agents/claude-code";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { claudeCodeCodeHarness } from "./claude-code.code";
import claudeCodeRoutes from "./claude-code.routes";
import { sharedClaudeWorkerLocator } from "./claude-code.worker";

export const claudeCodePlugin: AppPlugin = definePlugin({
  id: "claude-code",
  harnesses: ({ env }) => {
    const worker = sharedClaudeWorkerLocator(env);
    return [claudeCodeHarness(worker ? { worker } : {})];
  },
  surface: {
    routes: claudeCodeRoutes,
    codeHarness: claudeCodeCodeHarness,
    providerKinds: [
      {
        kind: "claude-plan",
        connectionless: true,
        singleAccount: true,
        fallback: true,
        maxTurns: true,
        listModels: () =>
          discoverClaudePlan(() => {
            const locator = sharedClaudeWorkerLocator();
            if (!locator) throw new Error("There is no sandbox to run Claude Code on.");
            return listClaudeCodeModels(() => locator.resolve());
          }),
      },
    ],
    terminalLines: () => ({ "claude-login": claudeLoginShellLine() }),
  },
  start({ runtime }) {
    if (runtime.catalog.claudePlan()?.enabled) sharedClaudeWorkerLocator()?.prepare();
  },
});
