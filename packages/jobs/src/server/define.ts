import type { z } from "zod";
import { scheduleJob } from "./queue";
import type { JobSchedule } from "./schema";
import { jobRunner } from "./tick";
import type {
  JobHandler,
  JobPayloadSchema,
  RegisteredJob,
  ScheduleJobOptions,
  SendJobOptions,
} from "./types";
import { parseJobPayload } from "./validation";

export interface JobDefinition<S extends JobPayloadSchema> extends RegisteredJob {
  readonly schema: S;
  readonly handler: JobHandler<z.output<S>>;
  enqueue(data: z.input<S>, options?: SendJobOptions): Promise<string>;
  schedule(data: z.input<S>, cron: string, options?: ScheduleJobOptions): Promise<JobSchedule>;
}

export function defineJob<S extends JobPayloadSchema>(
  name: string,
  schema: S,
  handler: JobHandler<z.output<S>>,
): JobDefinition<S> {
  const job: JobDefinition<S> = {
    name,
    schema,
    handler,
    async enqueue(data, options) {
      jobRunner.assertHandles(name);
      await parseJobPayload(name, schema, data);
      return (await jobRunner.transitions.enqueue({ ...options, name, data })).id;
    },
    async schedule(data, cron, options) {
      jobRunner.assertHandles(name);
      await parseJobPayload(name, schema, data);
      return scheduleJob(name, data, cron, options);
    },
  };
  jobRunner.track(job);
  return job;
}
