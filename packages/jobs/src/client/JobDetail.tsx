import { Button } from "@groot/ui/button";
import { Section } from "@groot/shell/components/layout/Section";
import { ErrorState } from "@groot/ui/empty-state";
import { Skeleton } from "@groot/ui/loading-skeleton";
import { DataField, DataFields } from "@groot/ui/display";
import { monoClass } from "@groot/ui/typography";
import { StatusBadge } from "@groot/ui";
import { PageContainer } from "@groot/shell/components/layout/PageContainer";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { JobActions } from "./components/JobActions";
import { JobJsonBlock } from "./components/JobJsonBlock";
import { JobLogs } from "./components/JobLogs";
import { JobOverview } from "./components/JobOverview";
import { JobDetailSkeleton } from "./components/skeletons";
import { useJobDetail } from "./useJobDetail";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";

export function JobDetail() {
  const navigate = useNavigate();
  const { job, loading, error, logs } = useJobDetail();

  if (loading) {
    return (
      <PageContainer maxWidth="5xl" className="px-4 pt-6 sm:px-6">
        <div className="flex items-center gap-1 text-sm text-muted-foreground">
          <Skeleton className="h-4 w-10" />
          <ChevronRight className="size-3.5" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="mt-4">
          <JobDetailSkeleton />
        </div>
      </PageContainer>
    );
  }

  if (!job) {
    return (
      <PageContainer maxWidth="5xl" className="px-4 pt-6 sm:px-6">
        <Button variant="ghost" size="sm" onClick={() => navigate("/jobs")} className="mb-4 -ml-2">
          <ArrowLeft />
          Back to Jobs
        </Button>
        <ErrorState
          title="Job Not Found"
          description={error || "The job you are looking for does not exist."}
        />
      </PageContainer>
    );
  }

  const actions = <JobActions job={job} onDeleted={() => navigate("/jobs")} />;

  return (
    <PageLayout
      maxWidth="5xl"
      title={job.name}
      titleAdornment={<StatusBadge status={job.state} />}
      description={<span className="truncate font-mono text-xs">{job.id}</span>}
      backTo="/jobs"
      actions={actions}
    >
      <JobOverview job={job} />

      <JobJsonBlock label="Data" value={job.data} />

      {job.output != null && <JobJsonBlock label="Output" value={job.output} />}

      {job.error && (
        <Section title="Error">
          <pre className="overflow-x-auto rounded-lg bg-destructive/10 p-3 text-xs whitespace-pre-wrap text-destructive">
            {job.error}
          </pre>
        </Section>
      )}

      {job.singletonKey && (
        <Section title="Singleton">
          <DataFields columns={2}>
            <DataField label="Key" valueClassName={monoClass}>
              {job.singletonKey}
            </DataField>
          </DataFields>
        </Section>
      )}

      <JobLogs logs={logs} />
    </PageLayout>
  );
}
