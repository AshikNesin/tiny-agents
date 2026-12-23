import { z } from "zod";
import { checkSchema, endsSchema, scheduleSchema, tzSchema } from "./routines.schedule";
import { MAX_NAME_CHARS, MAX_PROGRESS_CHARS, MAX_PROMPT_CHARS } from "../schedule";

const MAX_MODEL_CHARS = 200;

const routineFields = {
  name: z.string().trim().min(1, "Name is required").max(MAX_NAME_CHARS),
  prompt: z.string().trim().min(1, "Prompt is required").max(MAX_PROMPT_CHARS),
  action: z.enum(["say", "ask"]),
  request: z.string().trim().max(MAX_PROMPT_CHARS).nullable(),
  schedule: scheduleSchema,
  tz: tzSchema.nullable(),
  check: checkSchema.nullable(),
  model: z.string().trim().min(1).max(MAX_MODEL_CHARS).nullable(),
  ends: endsSchema.nullable(),
};

export const createRoutineSchema = z.object({
  botId: z.string().min(1, "Bot is required"),
  ...routineFields,
  action: routineFields.action.optional().default("ask"),
  request: routineFields.request.optional(),
  tz: routineFields.tz.optional(),
  check: routineFields.check.optional(),
  model: routineFields.model.optional(),
  ends: routineFields.ends.optional(),
  enabled: z.boolean().optional().default(true),
  test: z.boolean().optional().default(false),
});

export const updateRoutineSchema = z
  .object({
    botId: z.string().min(1).optional(),
    name: routineFields.name.optional(),
    prompt: routineFields.prompt.optional(),
    action: routineFields.action.optional(),
    request: routineFields.request.optional(),
    schedule: scheduleSchema.optional(),
    tz: routineFields.tz.optional(),
    check: routineFields.check.optional(),
    model: routineFields.model.optional(),
    ends: routineFields.ends.optional(),
    enabled: z.boolean().optional(),
    progress: z.string().max(MAX_PROGRESS_CHARS).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "No fields to update" });

export const rotateHookSchema = z.strictObject({ signed: z.boolean() });

export const listRunsSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export type CreateRoutineDTO = z.infer<typeof createRoutineSchema>;
export type UpdateRoutineDTO = z.infer<typeof updateRoutineSchema>;
