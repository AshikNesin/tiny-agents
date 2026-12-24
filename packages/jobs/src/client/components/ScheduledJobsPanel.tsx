import { Button } from "@groot/ui/button";
import { listRowGridClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { tableColumnHeaderClass } from "@groot/ui/table";
import { Section } from "@groot/shell/components/layout/Section";
import { QueryView } from "@groot/shell/lib/query-view";
import { jobsApi } from "@groot/jobs/client/api";
import { jobsKeys, useScheduledJobs } from "@groot/jobs/client/queries";
import type { JobSchedule } from "@groot/jobs/client/types";
import { useAction } from "@groot/shell/lib/feedback";
import { Pencil, Trash2 } from "lucide-react";
import { ScheduleJobDialog } from "./ScheduleJobDialog";
import { ScheduledJobsSkeleton } from "./skeletons";

function hasData(data: unknown): boolean {
  if (data === null || data === undefined) return false;
  return typeof data !== "object" || Object.keys(data).length > 0;
}

function EditScheduleButton({
  schedule,
  className,
}: {
  schedule: JobSchedule;
  className?: string;
}) {
  return (
    <ScheduleJobDialog
      schedule={schedule}
      trigger={
        <Button
          variant="ghost"
          size="icon-sm"
          className={className}
          title="Edit schedule"
          aria-label={`Edit schedule ${schedule.name}`}
        >
          <Pencil />
        </Button>
      }
    />
  );
}

export function ScheduledJobsPanel() {
  return (
    <QueryView
      query={useScheduledJobs()}
      loading={<ScheduledJobsSkeleton />}
      subject="the scheduled jobs"
      compact
      empty={null}
    >
      {(schedules) => <ScheduledJobs schedules={schedules} />}
    </QueryView>
  );
}

function ScheduledJobs({ schedules }: { schedules: JobSchedule[] }) {
  const cancel = useAction((jobName: string) => jobsApi.cancelScheduledJob(jobName), {
    confirm: (jobName) => ({
      title: `Cancel scheduled job "${jobName}"?`,
      description: "The schedule will stop running; already-queued jobs are unaffected.",
      confirmLabel: "Cancel schedule",
      destructive: true,
    }),
    success: { title: "Success", description: "Scheduled job has been cancelled" },
    errorTitle: "Error",
    fallback: "Failed to cancel scheduled job",
    invalidate: [jobsKeys.scheduled],
  });

  return (
    <Section title="Scheduled jobs" meta={`${schedules.length} total`}>
      <div>
        <div className="hidden lg:block">
          <div className="grid h-9 grid-cols-12 items-center gap-4 border-b border-border px-2">
            <div className={cn(tableColumnHeaderClass, "col-span-3")}>Job name</div>
            <div className={cn(tableColumnHeaderClass, "col-span-3")}>Schedule</div>
            <div className={cn(tableColumnHeaderClass, "col-span-2")}>Timezone</div>
            <div className={cn(tableColumnHeaderClass, "col-span-3")}>Data</div>
            <div className="col-span-1" />
          </div>
          <div className="divide-y divide-border">
            {schedules.map((job) => (
              <div key={job.name} className={cn(listRowGridClass, "group rounded-none")}>
                <div className="col-span-3 font-medium text-foreground">{job.name}</div>
                <div className="col-span-3 font-mono text-xs text-muted-foreground">{job.cron}</div>
                <div className="col-span-2 text-muted-foreground">
                  {job.timezone || "Server time"}
                </div>
                <div className="col-span-3">
                  {hasData(job.data) && (
                    <pre className="max-w-xs truncate rounded-md bg-muted px-1.5 py-1 font-mono text-xs">
                      {JSON.stringify(job.data)}
                    </pre>
                  )}
                </div>
                <div className="col-span-1 flex justify-end gap-0.5">
                  <EditScheduleButton
                    schedule={job}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void cancel.run(job.name)}
                    disabled={cancel.isPending}
                    className="text-destructive hover:text-destructive opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                    title="Cancel schedule"
                    aria-label={`Cancel schedule ${job.name}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="lg:hidden divide-y divide-border">
          {schedules.map((job) => (
            <div key={job.name} className="space-y-2 py-2.5">
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">{job.name}</span>
                <div className="flex gap-0.5">
                  <EditScheduleButton schedule={job} />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => void cancel.run(job.name)}
                    disabled={cancel.isPending}
                    className="text-destructive hover:text-destructive"
                    title="Cancel schedule"
                    aria-label={`Cancel schedule ${job.name}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
              <div className="text-xs space-y-1">
                <div>
                  <span className="text-muted-foreground">Schedule: </span>
                  <span className="font-mono">{job.cron}</span>
                </div>
                {hasData(job.data) && (
                  <div>
                    <span className="text-muted-foreground">Data: </span>
                    <span className="font-mono text-2xs">{JSON.stringify(job.data)}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}
