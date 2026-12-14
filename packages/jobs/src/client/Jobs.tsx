import { Button } from "@groot/ui/button";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/utils";
import { AddJobDialog } from "./components/AddJobDialog";
import { ScheduleJobDialog } from "./components/ScheduleJobDialog";
import { JobsFilters } from "./components/JobsFilters";
import { JobsStats } from "./components/JobsStats";
import { JobsTable } from "./components/JobsTable";
import { ScheduledJobsPanel } from "./components/ScheduledJobsPanel";
import { jobsKeys } from "./queries";
import { useJobs } from "./useJobs";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

export function Jobs() {
  const j = useJobs();
  const queryClient = useQueryClient();
  const refreshing = useIsFetching({ queryKey: jobsKeys.all }) > 0;
  const refresh = () => {
    void queryClient.refetchQueries({ queryKey: jobsKeys.all, type: "active" });
  };

  const actions = (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={refresh}
        disabled={refreshing}
        title="Refresh"
        aria-label="Refresh"
      >
        <RefreshCw className={refreshing ? "animate-spin" : undefined} />
      </Button>
      <ScheduleJobDialog />
      <AddJobDialog />
    </>
  );

  const updated = j.lastRefreshed ? (
    <span className="truncate text-xs text-muted-foreground">
      Updated {formatRelativeTime(j.lastRefreshed)}
      {refreshing ? " · refreshing…" : ""}
    </span>
  ) : undefined;

  return (
    <PageLayout title="Jobs" titleAdornment={updated} actions={actions} maxWidth="5xl">
      <JobsStats filter={j.filter} />

      <JobsFilters filter={j.filter} />

      <JobsTable
        key={j.filter.filterKey}
        jobs={j.jobs}
        loading={j.loading}
        total={j.total}
        error={j.error}
        onErrorRetry={refresh}
        state={j.filter.state}
        page={j.filter.page}
        onPage={j.filter.goToPage}
      />

      <ScheduledJobsPanel />
    </PageLayout>
  );
}
