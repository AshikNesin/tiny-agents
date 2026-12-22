import { defineMachine } from "../state-machine";
import type { StatusLabels } from "./status-label";

export const problemMachine = defineMachine({
  name: "self-heal problem",
  states: [
    "new",
    "expected",
    "watching",
    "setup",
    "unsure",
    "queued",
    "fixing",
    "verifying",
    "resolved",
    "unproven",
    "gave_up",
  ],
  initial: ["new"],
  transitions: {
    new: ["expected", "watching", "setup", "unsure", "queued"],
    expected: ["watching", "setup", "queued"],
    watching: ["new", "expected", "setup", "queued"],
    setup: ["new", "expected", "watching", "queued"],
    unsure: ["expected", "watching", "setup", "queued"],
    queued: ["expected", "watching", "setup", "fixing"],
    fixing: ["verifying", "gave_up"],
    verifying: ["resolved", "unproven", "queued", "gave_up"],
    resolved: ["expected", "watching", "setup", "queued", "gave_up"],
    unproven: ["expected", "watching", "setup", "queued", "gave_up"],
    gave_up: ["expected", "watching", "setup", "queued", "verifying"],
  },
});

export type ProblemState = (typeof problemMachine.states)[number];

export const problemLabels: StatusLabels<ProblemState> = {
  new: { label: "Not checked yet", tone: "neutral" },
  expected: { label: "Expected", tone: "neutral" },
  watching: { label: "Temporary", tone: "info" },
  setup: { label: "Your setup", tone: "warning" },
  unsure: { label: "Not sure", tone: "warning" },
  queued: { label: "Bug, waiting to send", tone: "info" },
  fixing: { label: "Being fixed", tone: "info" },
  verifying: { label: "Fixed, watching", tone: "info" },
  resolved: { label: "Fixed", tone: "success" },
  unproven: { label: "Fixed, not proven", tone: "success" },
  gave_up: { label: "Needs you", tone: "danger" },
};

export const fixMachine = defineMachine({
  name: "self-heal fix",
  states: ["sending", "running", "needs_user", "waiting_merge", "done", "failed"],
  initial: ["sending"],
  transitions: {
    sending: ["running", "failed"],
    running: ["needs_user", "waiting_merge", "done", "failed"],
    needs_user: ["running", "done", "failed"],
    waiting_merge: ["running", "done", "failed"],
    done: [],
    failed: [],
  },
});

export type FixStatus = (typeof fixMachine.states)[number];

const ACTIVE_FIX_STATES: readonly FixStatus[] = ["sending", "running"];
const OWNER_FIX_STATES: readonly FixStatus[] = ["needs_user", "waiting_merge"];

export const OPEN_FIX_STATES: readonly FixStatus[] = [...ACTIVE_FIX_STATES, ...OWNER_FIX_STATES];

export const fixIsActive = (status: FixStatus): boolean => ACTIVE_FIX_STATES.includes(status);

export const fixWaitsForOwner = (status: FixStatus): boolean => OWNER_FIX_STATES.includes(status);
