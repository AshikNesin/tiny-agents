import { defineMachine } from "../state-machine";
import type { StatusLabels } from "./status-label";

export const handoffMachine = defineMachine({
  name: "code hand-off",
  states: ["starting", "unsent", "running", "needs_user", "done", "failed", "stopping", "stopped"],
  initial: ["starting"],
  transitions: {
    starting: ["running", "unsent"],
    unsent: ["running", "failed"],
    running: ["needs_user", "done", "failed", "stopping"],
    needs_user: ["running", "done", "failed", "stopping"],
    stopping: ["stopped"],
    done: ["running"],
    failed: ["running"],
    stopped: ["running"],
  },
});

export type HandoffStatus = (typeof handoffMachine.states)[number];

export function asksOwner(handoff: { status: HandoffStatus; dismissed: boolean }): boolean {
  return handoff.status === "needs_user" && !handoff.dismissed;
}

export const OPEN_HANDOFF_STATES: readonly HandoffStatus[] = ["starting", "running", "needs_user"];

export const handoffStatusLabels: StatusLabels<HandoffStatus> = {
  starting: { label: "Sending", tone: "info" },
  unsent: { label: "Not sent", tone: "warning" },
  running: { label: "Working", tone: "info" },
  needs_user: { label: "Needs you", tone: "warning" },
  done: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  stopping: { label: "Stopping", tone: "info" },
  stopped: { label: "Stopped", tone: "neutral" },
};
