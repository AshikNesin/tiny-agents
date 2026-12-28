import { z } from "zod";
import { taskMachine } from "../../../shared/machines/task";
import type { TaskPriority } from "../contract";
import { DISMISS_REASONS } from "../../../shared/checkin";
import { approvalSchema, sendMessageSchema } from "../../../server/api/bots/bots.schema";

const TASK_STATUSES = taskMachine.states;
const TASK_PRIORITIES = [
  "low",
  "medium",
  "high",
  "urgent",
] as const satisfies readonly TaskPriority[];

export const createTaskSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(300),
  description: z.string().trim().max(2000).optional().default(""),
  status: z.enum(TASK_STATUSES).optional().default("todo"),
  priority: z.enum(TASK_PRIORITIES).optional().default("medium"),
  dueAt: z.coerce.date().nullish(),
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(300).optional(),
    description: z.string().trim().max(2000).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueAt: z.coerce.date().nullish(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "No fields to update" });

export const handOverSchema = z.object({
  text: z.string().trim().min(1, "Say what you want done").max(8000),
  botId: z.string().min(1).max(64).optional(),
  watch: z.boolean().optional(),
});

export const dismissSchema = z.object({ reason: z.enum(DISMISS_REASONS).optional() });

export const moveSchema = z.object({ botId: z.string().min(1).max(64) });

export const replySchema = z
  .object({
    requestId: sendMessageSchema.shape.requestId.optional(),
    text: z.string().trim().max(8000),
    attachments: sendMessageSchema.shape.attachments,
    tools: sendMessageSchema.shape.tools,
    whenBusy: z.enum(["steer", "followUp"]).optional(),
  })
  .refine((data) => data.text.length > 0 || (data.attachments?.length ?? 0) > 0, {
    message: "A reply needs some text or a file",
    path: ["text"],
  });

export const taskApprovalSchema = approvalSchema;

const ASK_KEY = /^(?:(?:task|chat|handoff):[\w-]{1,64}|t3code:sign_in)$/;

export const snoozeSchema = z.object({
  key: z.string().regex(ASK_KEY, "Unknown ask"),
  until: z.coerce.date().nullable(),
});
