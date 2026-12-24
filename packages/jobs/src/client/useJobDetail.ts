import { jobsApi } from "./api";
import { JOBS_STALE_TIME, jobsKeys } from "./queries";
import { isTerminalJobState } from "../lifecycle";
import { useParams } from "react-router-dom";
import { isGone, usePageQuery } from "@groot/shell/lib/query-view";

const POLL_INTERVAL_MS = 2000;

export function useJobDetail() {
  const { jobId } = useParams<{ jobId: string }>();

  return usePageQuery({
    queryKey: jobsKeys.detail(jobId ?? ""),
    queryFn: async () => {
      if (!jobId) throw new Error("Missing job id");
      const job = await jobsApi.getJob(jobId);
      const logs = await jobsApi.getJobLogs(jobId);
      return { job, logs };
    },
    staleTime: JOBS_STALE_TIME,
    refetchInterval: (q) => {
      const job = q.state.data?.job;
      return job && !isTerminalJobState(job.state) && !isGone(q.state.error)
        ? POLL_INTERVAL_MS
        : false;
    },
  });
}
