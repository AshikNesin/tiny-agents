import type { HarnessPlugin } from "../../engine";
import type { WebSocketLike } from "./client";
import { ClaudeCodeEngine, legacyTranscriptPath } from "./engine";
import { claudePlanState } from "./plan";
import type { ClaudeWorkerLocator } from "./sandbox-worker";

export interface ClaudeCodeHarnessOptions {
  worker?: ClaudeWorkerLocator;
  connect?: (url: string, token: string) => WebSocketLike;
}

export function claudeCodeHarness(options: ClaudeCodeHarnessOptions = {}): HarnessPlugin {
  return {
    kind: "claude-code",
    open: (host) =>
      new ClaudeCodeEngine({
        harness: host.harness,
        plan: () => claudePlanState(host.catalog()),
        ...(host.storePath ? { legacyPath: legacyTranscriptPath(host.storePath) } : {}),
        worker: options.worker,
        ...(options.connect ? { connect: options.connect } : {}),
        onBusy: (ref) => host.busyChanged(ref),
        fallback: (ref, input) => host.submitToPi(ref, input),
        onReport: (error) => host.report(error),
        gate: host.gate,
        catalog: () => host.catalog(),
        capabilities: () => host.capabilities(),
      }),
  };
}
