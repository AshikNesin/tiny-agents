import { StatTile } from "@groot/ui/stat-tile";
import { QueryView } from "@groot/shell/lib/query-view";
import { useJobStats } from "@groot/jobs/client/queries";
import type { StateTab } from "@groot/jobs/client/constants";
import type { JobStats } from "@groot/jobs/client/types";
import type { JobsFilter } from "@groot/jobs/client/useJobsFilter";
import { JobsStatsSkeleton } from "./skeletons";

type StatItem = {
  key: StateTab;
  label: string;
  value: number;
  colorClass: string;
};

type Props = {
  filter: Pick<JobsFilter, "state" | "setState">;
};

export function JobsStats({ filter }: Props) {
  return (
    <QueryView
      query={useJobStats()}
      loading={<JobsStatsSkeleton />}
      subject="the job counts"
      compact
    >
      {(stats) => <StatRow stats={stats} filter={filter} />}
    </QueryView>
  );
}

function StatRow({ stats, filter }: Props & { stats: JobStats }) {
  const items: StatItem[] = [
    {
      key: "all",
      label: "Total",
      value: stats.active + stats.created + stats.failed + stats.completed + stats.cancelled,
      colorClass: "text-foreground",
    },
    {
      key: "active",
      label: "Active",
      value: stats.active,
      colorClass: "text-info",
    },
    {
      key: "created",
      label: "Created",
      value: stats.created,
      colorClass: "text-muted-foreground",
    },
    {
      key: "failed",
      label: "Failed",
      value: stats.failed,
      colorClass: "text-destructive",
    },
    {
      key: "completed",
      label: "Completed",
      value: stats.completed,
      colorClass: "text-success",
    },
    {
      key: "cancelled",
      label: "Cancelled",
      value: stats.cancelled,
      colorClass: "text-muted-foreground",
    },
  ];

  return (
    <div className="grid grid-cols-3 border-t border-l border-border lg:grid-cols-6">
      {items.map((item) => (
        <StatTile
          key={item.key}
          label={item.label}
          value={item.value.toLocaleString()}
          valueClassName={item.value > 0 ? item.colorClass : "text-muted-foreground"}
          className="min-w-0 border-r border-b border-border"
          active={filter.state === item.key}
          onClick={() => filter.setState(item.key)}
        />
      ))}
    </div>
  );
}
