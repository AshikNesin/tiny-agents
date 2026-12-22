import type { ToolExecutionResult } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { isUnattendedConversation } from "../approvals";
import type { GateHooks } from "../approvals";
import type { Capability } from "../capabilities";
import { defineToolkit, tool } from "../toolkit";
import { toolIdempotencyKey } from "./tasks";
import { fail, ok } from "./result";
import { errorText } from "@tiny-agents/std";

export const REPORT_ROUTINE_BLOCKED = "report_routine_blocked";
export const SAVE_ROUTINE_PROGRESS = "save_routine_progress";
const MAX_BLOCKED_REASON = 300;
const MAX_ROUTINE_PROGRESS = 1_500;

export type RoutineSchedule =
  | { kind: "once"; at: string }
  | { kind: "cron"; expr: string }
  | { kind: "interval"; minutes: number }
  | { kind: "manual" };

export type RoutineScheduleInput = RoutineSchedule | { kind: "at"; local: string };

export type RoutineAction = "say" | "ask";

export type RoutineEnds = { afterRuns: number } | { until: string };

export interface RoutineRecord {
  id: string;
  name: string;
  prompt: string;
  action: RoutineAction;
  schedule: RoutineSchedule;
  timeZone: string;
  check: string | null;
  enabled: boolean;
  sentence: string;
  nextFireTimes: string[];
  nextRunAt: string | null;
  allow: string[];
  tested?: { status: string; detail: string | null };
}

export interface RoutineUpdateInput {
  name?: string;
  prompt?: string;
  action?: RoutineAction;
  schedule?: RoutineScheduleInput;
  tz?: string | null;
  check?: string | null;
  ends?: RoutineEnds | null;
  enabled?: boolean;
  allow?: string[];
}

interface RoutineCreateInput {
  idempotencyKey: string;
  name: string;
  prompt: string;
  action: RoutineAction;
  schedule: RoutineScheduleInput;
  tz?: string;
  check?: string;
  ends?: RoutineEnds;
  allow?: string[];
}

export interface RoutineStore {
  create(conversationId: number, input: RoutineCreateInput): Promise<RoutineRecord>;
  list(conversationId: number): Promise<RoutineRecord[]>;
  update(
    conversationId: number,
    id: string,
    input: RoutineUpdateInput,
  ): Promise<RoutineRecord | undefined>;
  remove(conversationId: number, id: string): Promise<boolean>;
  runNow(conversationId: number, id: string): Promise<{ runId: string }>;
  saveProgress(conversationId: number, text: string): Promise<boolean>;
}

const nameSchema = Type.String({ minLength: 1, maxLength: 80 });
const promptSchema = Type.String({ minLength: 1, maxLength: 20_000 });
const idSchema = Type.String({ minLength: 1 });

type ScheduleInput = RoutineScheduleInput | { kind: "in"; minutes: number };

const scheduleSchema = Type.Unsafe<ScheduleInput>(
  Type.Union([
    Type.Object({
      kind: Type.Literal("in"),
      minutes: Type.Integer({
        minimum: 1,
        maximum: 10_080,
        description: "Once, this many minutes from now",
      }),
    }),
    Type.Object({
      kind: Type.Literal("at"),
      local: Type.String({
        description:
          'Once, at a wall-clock time in the routine\'s time zone: "HH:MM" (next time that comes) ' +
          'or "YYYY-MM-DD HH:MM"',
      }),
    }),
    Type.Object({
      kind: Type.Literal("cron"),
      expr: Type.String({
        description:
          '5-field cron in the routine\'s time zone, e.g. "0 9 * * 1-5" (weekdays 09:00)',
      }),
    }),
    Type.Object({
      kind: Type.Literal("interval"),
      minutes: Type.Integer({
        minimum: 5,
        maximum: 1440,
        description: "Every N minutes; under 60 needs a check URL",
      }),
    }),
    Type.Object(
      {
        kind: Type.Literal("manual"),
      },
      { description: "No clock: runs only when started by hand or by its webhook" },
    ),
  ]),
);

const actionSchema = Type.Unsafe<RoutineAction>(
  Type.Union([Type.Literal("say"), Type.Literal("ask")], {
    description:
      "say: post prompt as-is, no model, for plain reminders. ask (default): run prompt as a " +
      "fresh lean task and post the reply.",
  }),
);

const checkSchema = Type.String({
  format: "uri",
  description:
    "Optional URL fetched first each run; the run is skipped, at no model cost, while it hasn't changed",
});

const tzSchema = Type.String({
  description: "IANA time zone, e.g. Europe/London; omit for the owner's",
});

const endsSchema = Type.Unsafe<RoutineEnds>(
  Type.Union([
    Type.Object({ afterRuns: Type.Integer({ minimum: 1, maximum: 10_000 }) }),
    Type.Object({ until: Type.String({ format: "date-time" }) }),
  ]),
);

const allowSchema = Type.Array(Type.String({ minLength: 1 }), {
  maxItems: 20,
  description:
    'Tools this routine\'s runs may use without asking, e.g. ["browser_run"]. A routine run ' +
    "has nobody to approve a call, so a tool on Ask is refused there. The owner approves this " +
    "list themselves on this call's card. Only for this routine's runs, never the chat. " +
    "On update it replaces the list; [] clears it.",
});

const grantsTools: GateHooks<{ allow?: string[] }> = {
  plan: async (args, _api, _context, toolAsks) =>
    args.allow && args.allow.length > 0 ? { ask: true, personal: true } : { ask: toolAsks },
};

function resolveSchedule(schedule: ScheduleInput, now: () => Date): RoutineScheduleInput {
  if (schedule.kind !== "in") return schedule;
  return { kind: "once", at: new Date(now().getTime() + schedule.minutes * 60_000).toISOString() };
}

async function attempt(work: () => Promise<ToolExecutionResult>): Promise<ToolExecutionResult> {
  try {
    return await work();
  } catch (error) {
    const reason = errorText(error);
    return fail(reason);
  }
}

function confirmationCard(routine: RoutineRecord): string {
  const fires =
    routine.nextFireTimes.length > 0
      ? routine.nextFireTimes.map((time) => `- ${time}`).join("\n")
      : "- none yet";
  return [
    `${routine.id} "${routine.name}"`,
    `Schedule: ${routine.sentence}${routine.enabled ? "" : " (paused)"}`,
    `Next runs (${routine.timeZone}):`,
    fires,
    `${routine.action === "say" ? "Says" : "Asks"}: ${routine.prompt.length > 200 ? `${routine.prompt.slice(0, 200)}...` : routine.prompt}`,
    ...(routine.check ? [`Runs only when this changes: ${routine.check}`] : []),
    ...(routine.allow.length > 0 ? [`Runs without asking: ${routine.allow.join(", ")}`] : []),
    ...(routine.tested
      ? [
          `Test run: ${routine.tested.status}${routine.tested.detail ? ` (${routine.tested.detail})` : ""}`,
        ]
      : []),
  ].join("\n");
}

function present(routine: RoutineRecord): string {
  const next = routine.nextFireTimes[0] ?? routine.nextRunAt ?? "no next run (paused)";
  return `[${routine.id}] ${routine.name}${routine.enabled ? "" : " (paused)"}: ${routine.sentence}, next ${next}`;
}

const notFound = (id: string) => fail(`No routine with id "${id}".`);

export function createRoutinesToolkit(
  store: RoutineStore,
  options: { now?: () => Date } = {},
): Capability {
  const now = options.now ?? (() => new Date());
  const createRoutine = tool({
    name: "create_routine",
    ownerOnly: true,
    label: "Created routine",
    askLabel: "create a routine",
    summary: "Create a routine",
    description:
      "Create a routine: on its schedule this bot posts a message to the owner's chat. A say " +
      "routine posts the prompt as written (reminders); an ask routine runs the prompt as a " +
      "fresh task and posts the reply, or stays silent when the reply is NOTHING_NEW. Write an " +
      "ask prompt as a self-contained task. An ask routine runs once right away as a test; " +
      "if the test fails it is not kept. A run can't ask for approval, so list in allow any " +
      "tool on Ask it needs (such as the browser). Show the owner the returned card.",
    parameters: Type.Object({
      name: nameSchema,
      prompt: promptSchema,
      action: Type.Optional(actionSchema),
      schedule: scheduleSchema,
      check: Type.Optional(checkSchema),
      tz: Type.Optional(tzSchema),
      ends: Type.Optional(endsSchema),
      allow: Type.Optional(allowSchema),
    }),
    gate: grantsTools,
    replay: "safe",
    execute: async (args, api, context) =>
      attempt(async () => {
        const idempotencyKey = await toolIdempotencyKey(api, context);
        const routine = await store.create(Number(api.conversationId), {
          idempotencyKey,
          ...args,
          action: args.action ?? "ask",
          schedule: resolveSchedule(args.schedule, now),
        });
        return ok(`Created routine ${confirmationCard(routine)}`);
      }),
  });

  const listRoutines = tool({
    name: "list_routines",
    ownerOnly: true,
    label: "Listed routines",
    askLabel: "list routines",
    summary: "List routines",
    policy: { readOnly: true },
    description: "List the owner's routines with their schedules and next runs.",
    parameters: Type.Object({}),
    replay: "safe",
    execute: async (_args, api) =>
      attempt(async () => {
        const routines = await store.list(Number(api.conversationId));
        return ok(routines.length === 0 ? "No routines." : routines.map(present).join("\n"));
      }),
  });

  const updateRoutine = tool({
    name: "update_routine",
    ownerOnly: true,
    label: "Updated routine",
    askLabel: "update a routine",
    summary: "Update a routine",
    description:
      "Update a routine by id; omit fields that stay. enabled false pauses, true resumes. " +
      "When a run was refused a tool that needs approval, add that tool to allow.",
    parameters: Type.Object({
      id: idSchema,
      name: Type.Optional(nameSchema),
      prompt: Type.Optional(promptSchema),
      action: Type.Optional(actionSchema),
      schedule: Type.Optional(scheduleSchema),
      check: Type.Optional(Type.Union([checkSchema, Type.Null()])),
      tz: Type.Optional(Type.Union([tzSchema, Type.Null()])),
      ends: Type.Optional(Type.Union([endsSchema, Type.Null()])),
      enabled: Type.Optional(Type.Boolean()),
      allow: Type.Optional(allowSchema),
    }),
    gate: grantsTools,
    replay: "safe",
    execute: async (args, api) =>
      attempt(async () => {
        const { id, schedule, ...rest } = args;
        const input = schedule ? { ...rest, schedule: resolveSchedule(schedule, now) } : rest;
        const routine = await store.update(Number(api.conversationId), id, input);
        return routine ? ok(`Updated routine ${confirmationCard(routine)}`) : notFound(id);
      }),
  });

  const report = (id: string, removed: boolean) =>
    removed ? ok(`Deleted routine ${id}.`) : notFound(id);
  const deleteRoutine = tool({
    name: "delete_routine",
    policy: { askOnly: true },
    ownerOnly: true,
    label: "Deleted routine",
    askLabel: "delete a routine",
    summary: "Delete a routine",
    description: "Permanently delete a routine (and its run history) by id.",
    parameters: Type.Object({ id: idSchema }),
    replay: "safe",
    execute: async (args, api, context) =>
      attempt(async () => {
        const outcome = await api.memo<boolean>("delete_routine:removed", context);
        if (outcome !== undefined) return report(args.id, outcome);
        const resumed = (await api.memo<boolean>("delete_routine:started", context)) === true;
        await api.memo("delete_routine:started", true, context);
        const removed = (await store.remove(Number(api.conversationId), args.id)) || resumed;
        return report(args.id, await api.memo("delete_routine:removed", removed, context));
      }),
  });

  const runRoutineNow = tool({
    name: "run_routine_now",
    ownerOnly: true,
    label: "Ran routine now",
    askLabel: "run a routine now",
    summary: "Run a routine now",
    description: "Run a routine once now, e.g. to test it.",
    parameters: Type.Object({ id: idSchema }),
    replay: "safe",
    execute: async (args, api) =>
      attempt(async () => {
        const { runId } = await store.runNow(Number(api.conversationId), args.id);
        return ok(
          `Routine ${args.id} is running now (run ${runId}); it posts its message in the owner's ` +
            "chat when done, or nothing if there is nothing new.",
        );
      }),
  });

  const reportBlocked = tool({
    name: REPORT_ROUTINE_BLOCKED,
    label: "Reported the routine blocked",
    askLabel: "report this routine run blocked",
    summary: "Flag a routine run that can't do its job",
    policy: { readOnly: true, unattendedOnly: true },
    description:
      "Only in a routine run: report that this run cannot do its job until the owner " +
      "fixes something (a missing vault login, a tool the routine isn't allowed, an account it " +
      "can't reach). Give the reason as what the owner must do, e.g. \"Needs a vault login for " +
      'the Gmail account". The run shows as needing the owner, and the routine pauses after ' +
      "3 runs in a row go wrong. Don't use it when there was simply nothing new.",
    parameters: Type.Object({
      reason: Type.String({ minLength: 1, maxLength: MAX_BLOCKED_REASON }),
    }),
    replay: "safe",
    execute: async (_args, api, context) => {
      if (!(await isUnattendedConversation(api, context))) {
        return fail("Only a routine run can report itself blocked.");
      }
      return ok(
        "Recorded: this run needs the owner's attention. Finish with a short reply saying what is needed.",
      );
    },
  });

  const saveProgress = tool({
    name: SAVE_ROUTINE_PROGRESS,
    label: "Saved routine progress",
    askLabel: "save this routine's progress note",
    summary: "Keep notes for this routine's next run",
    policy: { allowByDefault: true, unattendedOnly: true },
    description:
      "Only in a routine run: replace this routine's progress note, which the next run reads " +
      "instead of earlier results. Keep what the next run needs and can't look up again: what is " +
      "done, what is left, values to compare against. Send the whole note; empty clears it.",
    parameters: Type.Object({
      note: Type.String({ maxLength: MAX_ROUTINE_PROGRESS }),
    }),
    replay: "safe",
    execute: async (args, api) =>
      attempt(async () =>
        (await store.saveProgress(Number(api.conversationId), args.note))
          ? ok(args.note.trim() ? "Saved for the next run." : "Cleared the progress note.")
          : fail("Only a routine run has a progress note."),
      ),
  });

  return defineToolkit({
    id: "routines",
    cataloged: true,
    name: "Routines",
    description: "Schedule recurring or one-time routines for the owner",
    tools: [
      createRoutine,
      listRoutines,
      updateRoutine,
      deleteRoutine,
      runRoutineNow,
      reportBlocked,
      saveProgress,
    ],
  });
}
