import { ClaudePlan, claudePlanState } from "@tiny-agents/agent/claude-worker";
import { claudeCodeEndpoints as C } from "../../../shared/api/bots";
import { getAgentRuntime } from "../bots/bots.runtime";
import { reply, routes } from "../routes";
import { sharedClaudeWorkerLocator } from "../sandbox/claude-worker";

const router = routes();

function plan(): ClaudePlan {
  const runtime = getAgentRuntime();
  const worker = sharedClaudeWorkerLocator();
  return new ClaudePlan({
    state: () => claudePlanState(runtime.catalog),
    ...(worker ? { worker } : {}),
  });
}

router.on(C.status, (c) => reply(c, plan().status()));

router.on(C.account, async (c) => reply(c, await plan().account()));

export default router.hono;
