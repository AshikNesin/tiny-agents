import { Skeleton, SkeletonTable } from "@groot/ui/loading-skeleton";

function FieldSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-3 w-16" />
      <Skeleton className="h-4 w-20" />
    </div>
  );
}

export function JobsStatsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-3 border-t border-l border-border lg:grid-cols-6">
      {[...Array(count)].map((_, idx) => (
        <div
          key={idx.toString()}
          className="flex flex-col gap-1 border-r border-b border-border px-3 py-2.5"
        >
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-6 w-10" />
        </div>
      ))}
    </div>
  );
}

export function JobsTableSkeleton({ rows = 10 }: { rows?: number }) {
  return <SkeletonTable columns={5} rows={rows} />;
}

export function ScheduledJobsSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-3 w-16" />
      </div>
      <SkeletonTable columns={4} rows={rows} header={false} />
    </div>
  );
}

export function JobDetailSkeleton() {
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="mt-2 h-3 w-48 font-mono" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-20 rounded-lg" />
          <Skeleton className="h-7 w-20 rounded-lg" />
        </div>
      </div>
      <div className="mt-8 space-y-8">
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-3 lg:grid-cols-4">
          {[...Array(8)].map((_, i) => (
            <FieldSkeleton key={i.toString()} />
          ))}
        </div>
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    </>
  );
}
