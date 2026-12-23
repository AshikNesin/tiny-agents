import { defineMachine } from "../state-machine";
import type { StatusLabels } from "./status-label";

export const routineRunMachine = defineMachine({
  name: "routine run",
  states: ["running", "delivered", "quiet", "skipped", "needs_you", "failed", "cancelled"],
  initial: ["running", "delivered", "skipped", "failed"],
  transitions: {
    running: ["delivered", "quiet", "needs_you", "failed", "cancelled"],
    delivered: [],
    quiet: [],
    skipped: [],
    needs_you: [],
    failed: [],
    cancelled: [],
  },
});

export type RoutineRunStatus = (typeof routineRunMachine.states)[number];

export type RoutineTrigger = "schedule" | "manual" | "webhook" | "check" | "test";

export type SettledRoutineRunStatus = Exclude<RoutineRunStatus, "running">;

export const routineRunLabels: StatusLabels<RoutineRunStatus> = {
  running: { label: "running", tone: "neutral" },
  delivered: { label: "sent you a message", tone: "success" },
  quiet: { label: "nothing new", tone: "neutral" },
  skipped: { label: "skipped", tone: "neutral" },
  needs_you: { label: "needs you", tone: "warning" },
  failed: { label: "failed", tone: "danger" },
  cancelled: { label: "cancelled", tone: "neutral" },
};
