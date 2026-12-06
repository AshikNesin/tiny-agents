import {
  createClaudeCodeHarness,
  type HarnessInstance,
  type InstanceStatus,
} from "@tiny-agents/code/server";
import type { ModelOption } from "@tiny-agents/code/contracts";
import type { ClaudeAccountStatus } from "@tiny-agents/claude-code";
import { agentRuntimeReady, getAgentRuntime } from "../bots/bots.runtime";
import { claudeCodeSkills, claudeCodeTools, codeToolChoices } from "../code/code.tools";
import type { CodeHarnessInput } from "../../plugins";
import { sharedClaudeWorkerLocator } from "./claude-code.worker";

export function claudeCodeCodeHarness({
  env,
  host,
}: CodeHarnessInput): HarnessInstance | undefined {
  if (!agentRuntimeReady() || !getAgentRuntime().catalog.claudePlan()?.enabled) return undefined;
  const locator = sharedClaudeWorkerLocator(env);
  if (!locator) return undefined;
  let hint: InstanceStatus | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  const readLogin = () =>
    void locator
      .account()
      .then((account) => {
        hint = claudeSignInHint(account);
      })
      .catch(keepTheLastHintWhileTheWorkerIsUnreachable);
  const harness = createClaudeCodeHarness({
    host,
    resolveWorker: () => locator.resolve(),
    tools: claudeCodeTools(),
    toolChoices: () => codeToolChoices(),
    skills: claudeCodeSkills,
    status: () => hint ?? { state: "connected" },
    models: claudePlanModels,
  });
  return {
    ...harness,
    start() {
      harness.start();
      if (poll) return;
      readLogin();
      poll = setInterval(readLogin, 5 * 60_000);
      poll.unref?.();
    },
    stop() {
      clearInterval(poll);
      poll = undefined;
      harness.stop();
    },
  };
}

function keepTheLastHintWhileTheWorkerIsUnreachable(): void {}

function claudeSignInHint(account: ClaudeAccountStatus): InstanceStatus | undefined {
  if (account.state === "ready" && !account.subscription) {
    return {
      state: "reconnecting",
      detail: "Sign Claude Code in: Settings → Models → Claude plan → Sign in.",
    };
  }
  if (account.state === "installing") {
    return { state: "connecting", detail: "Setting up Claude Code on the sandbox…" };
  }
  if (account.state === "error") return { state: "reconnecting", detail: account.detail };
  return undefined;
}

function claudePlanModels(): ModelOption[] {
  if (!agentRuntimeReady()) return [];
  return getAgentRuntime()
    .catalog.list({ type: "chat", enabledOnly: true })
    .filter((model) => model.providerKind === "claude-plan" && model.available)
    .map((model) => ({
      id: model.upstreamId,
      label: model.name,
      contextWindow: model.contextWindow,
      supportsReasoning: model.reasoning,
      supportsImages: model.vision,
    }));
}
