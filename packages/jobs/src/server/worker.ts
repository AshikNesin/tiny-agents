import type { JobHandler, RegisteredJob } from "./types";
import { jobRunner } from "./tick";

export function registerJobs(jobs: readonly RegisteredJob[]): void {
  jobRunner.registerJobs(jobs);
}

/** @deprecated Use `defineJob()` and `registerJobs()`: this handler's payload is never parsed. */
export function registerJobHandler<T, R = unknown>(name: string, handler: JobHandler<T, R>): void {
  jobRunner.register(name, handler);
}

export function getRegisteredHandlers(): string[] {
  return jobRunner.handlerNames();
}

export function getJobHandler(name: string): JobHandler | undefined {
  return jobRunner.handler(name);
}

export function startWorkers(): Promise<void> {
  return jobRunner.start();
}

export function stopWorkers(): Promise<void> {
  return jobRunner.stop();
}
