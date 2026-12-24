import { jobsApi } from "./api";
import { JOBS_STALE_TIME, jobsKeys } from "./queries";
import { useJobsFilter } from "./useJobsFilter";
import { usePageQuery } from "@groot/shell/lib/query-view";
import { keepPreviousData } from "@tanstack/react-query";

export function useJobs() {
  const filter = useJobsFilter();

  const jobs = usePageQuery({
    queryKey: [
      ...jobsKeys.list,
      filter.state,
      filter.queue,
      filter.search.trim(),
      filter.preset,
      filter.page,
    ],
    queryFn: () => jobsApi.getJobs(filter.listParams()),
    placeholderData: keepPreviousData,
    staleTime: JOBS_STALE_TIME,
  });

  return {
    filter,
    jobs,
    lastRefreshed: jobs.dataUpdatedAt ? new Date(jobs.dataUpdatedAt) : null,
  };
}
