import type { z } from "zod";
import { Boom } from "@groot/core/errors";
import type { JobPayloadSchema } from "./types";

export {
  MAX_JOB_LOGS,
  bulkRerunSchema,
  createJobSchema,
  getJobsSchema,
  getLogsQuerySchema,
  paginationQuerySchema,
  scheduleJobSchema,
} from "./wire-types";

export async function parseJobPayload<S extends JobPayloadSchema>(
  name: string,
  schema: S,
  data: unknown,
): Promise<z.output<S>> {
  const result = await schema.safeParseAsync(JSON.parse(JSON.stringify(data ?? {})));
  if (result.success) return result.data;
  const details: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const field = ["data", ...issue.path].join(".");
    details[field] = [...(details[field] ?? []), issue.message];
  }
  const reasons = Object.entries(details).map(
    ([field, messages]) => `${field}: ${messages.join(", ")}`,
  );
  throw Boom.badRequest(
    `Invalid payload for job "${name}". ${reasons.join("; ")}`,
    details,
    "JOB_PAYLOAD_INVALID",
  );
}
