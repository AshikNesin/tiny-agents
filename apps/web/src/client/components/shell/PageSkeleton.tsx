import { matchPath, useLocation } from "react-router-dom";
import { Skeleton, SkeletonList, SkeletonTranscript } from "@groot/ui/loading-skeleton";

function HeaderSkeleton() {
  return (
    <div className="border-border flex h-12 shrink-0 items-center border-b px-3 sm:px-4">
      <Skeleton className="h-4 w-28" />
    </div>
  );
}

export function ChatSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <HeaderSkeleton />
      <SkeletonTranscript className="min-h-0 flex-1" />
    </div>
  );
}

export function PageSkeleton() {
  const { pathname } = useLocation();
  if (matchPath("/chats/:botId/*", pathname) || matchPath("/tasks/:id", pathname)) {
    return <ChatSkeleton />;
  }
  return (
    <div className="flex min-h-full flex-col">
      <HeaderSkeleton />
      <div className="mx-auto w-full max-w-3xl px-4 pt-6 sm:px-6">
        <SkeletonList rows={5} secondaryLine />
      </div>
    </div>
  );
}

export function ShellSkeleton() {
  return (
    <div className="bg-background flex h-dvh overflow-hidden">
      <div className="bg-sidebar border-sidebar-border hidden w-64 shrink-0 flex-col gap-2 border-r p-3 md:flex">
        <Skeleton className="h-5 w-28" />
        <SkeletonList rows={6} trailing={false} className="divide-y-0" />
      </div>
      <div className="min-w-0 flex-1">
        <PageSkeleton />
      </div>
    </div>
  );
}
