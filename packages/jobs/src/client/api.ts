import type { z } from "zod";
import { contractClient } from "@groot/shell/lib/contract-client";
import { jobsContract } from "../server/wire-types";
import type {
  AddJobOptions,
  BulkRerunResult,
  Job,
  JobLog,
  JobName,
  JobSchedule,
  JobStats,
  ScheduleJobOptions,
} from "./types";

const client = contractClient(jobsContract);

const payload = (data: Record<string, unknown>) => data as Record<string, z.JSONType>;

export const jobsApi = {
  async getJobStats(): Promise<JobStats> {
    return client.stats();
  },

  async getJobs({
    state,
    name,
    search,
    limit,
    offset,
    startDate,
    endDate,
  }: {
    state?: string;
    name?: string;
    search?: string;
    limit?: number;
    offset?: number;
    startDate?: string;
    endDate?: string;
  } = {}): Promise<{ jobs: Job[]; total: number }> {
    return client.list({ query: { state, name, search, limit, offset, startDate, endDate } });
  },

  async getJob(jobId: string): Promise<Job> {
    return client.get({ params: { jobId } });
  },

  async getJobLogs(jobId: string, afterId?: number): Promise<JobLog[]> {
    return client.logs({ params: { jobId }, query: { afterId: afterId || undefined } });
  },

  async retryJob(jobId: string): Promise<void> {
    await client.retry({ params: { jobId } });
  },

  async cancelJob(jobId: string): Promise<void> {
    await client.cancel({ params: { jobId } });
  },

  async resumeJob(jobId: string): Promise<void> {
    await client.resume({ params: { jobId } });
  },

  async deleteJob(jobId: string): Promise<void> {
    await client.remove({ params: { jobId } });
  },

  async rerunJob(jobId: string): Promise<{ newJobId: string }> {
    return client.rerun({ params: { jobId } });
  },

  async rerunJobs(jobIds: string[]): Promise<BulkRerunResult[]> {
    return client.bulkRerun({ body: { jobIds } });
  },

  async purgeJobsByState(state: string): Promise<{ deletedCount: number }> {
    const { count } = await client.purge({ params: { state } });
    return { deletedCount: count };
  },

  async addJob(
    jobName: JobName,
    data: Record<string, unknown>,
    options?: AddJobOptions,
  ): Promise<string> {
    const { jobId } = await client.add({ body: { jobName, data: payload(data), options } });
    return jobId;
  },

  async getAvailableJobs(): Promise<string[]> {
    return (await client.available()).jobs;
  },

  async getScheduledJobs(): Promise<JobSchedule[]> {
    return client.schedules();
  },

  async scheduleJob(
    jobName: JobName,
    cron: string,
    data: Record<string, unknown>,
    options?: ScheduleJobOptions,
  ): Promise<JobSchedule> {
    return client.schedule({ body: { jobName, data: payload(data), cron, options } });
  },

  async cancelScheduledJob(jobName: string): Promise<void> {
    await client.unschedule({ params: { jobName } });
  },
};
