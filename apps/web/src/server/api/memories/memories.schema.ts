import { z } from "zod";
import { MEMORY_PAGE_LIMITS } from "@tiny-agents/agent";

export const saveMemoryPageSchema = z.object({
  scope: z.enum(["owner", "bot"]),
  botId: z.string().min(1).nullable().optional(),
  path: z.string().trim().min(1).max(120),
  content: z.string().max(MEMORY_PAGE_LIMITS.topicMd),
  summary: z.string().max(MEMORY_PAGE_LIMITS.summaryMax).optional(),
  expectedRevision: z.number().int().positive().optional(),
  reason: z.string().trim().max(160).optional(),
});

export type SaveMemoryPageDTO = z.infer<typeof saveMemoryPageSchema>;
