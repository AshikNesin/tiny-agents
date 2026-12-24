import { Badge } from "@groot/ui/badge";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { Input } from "@groot/ui/input";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Tabs, TabsList, TabsTrigger } from "@groot/ui/tabs";
import { QueryView } from "@groot/shell/lib/query-view";
import { primaryOptions, secondaryOptions, STATE_TABS } from "@groot/jobs/client/constants";
import { useAvailableJobs } from "@groot/jobs/client/queries";
import type { JobsDatePreset, JobsFilter } from "@groot/jobs/client/useJobsFilter";
import { useState } from "react";
import { Calendar as CalendarIcon, Filter, MoreHorizontal, Search, X } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";

const DATE_PRESETS: { value: JobsDatePreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "last-7-days", label: "Last 7 Days" },
  { value: "this-month", label: "This month" },
  { value: "all", label: "All time" },
];

type Props = {
  filter: JobsFilter;
};

export function JobsFilters({ filter }: Props) {
  const { activeSecondaryTab } = filter;
  const availableJobs = useAvailableJobs();
  const [queueSearch, setQueueSearch] = useState("");
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <Tabs
        value={filter.state}
        onValueChange={(value) => {
          const tab = STATE_TABS.find((t) => t.value === value);
          if (tab) filter.setState(tab.value);
        }}
      >
        <div className="inline-flex items-center gap-0.5">
          <TabsList>
            {primaryOptions.map((option) => (
              <TabsTrigger key={option.value} value={option.value} aria-controls={undefined}>
                {option.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label={
                    activeSecondaryTab ? `State: ${activeSecondaryTab.label}` : "More job states"
                  }
                  className={cn(
                    "inline-flex h-7 items-center justify-center rounded-md px-2 text-ui whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    activeSecondaryTab
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                />
              }
            >
              {activeSecondaryTab ? (
                <span className="max-w-20 truncate">{activeSecondaryTab.label}</span>
              ) : (
                <MoreHorizontal className="size-4" />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {secondaryOptions.map((option) => (
                <DropdownMenuItem key={option.value} onSelect={() => filter.setState(option.value)}>
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Tabs>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="relative w-40 lg:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search..."
            value={filter.search}
            onChange={(e) => filter.setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        <DropdownMenu
          onOpenChange={(open) => {
            if (!open) setQueueSearch("");
          }}
        >
          <DropdownMenuTrigger render={<Button variant="ghost" />}>
            <Filter />
            <span className="sr-only lg:not-sr-only lg:max-w-24 lg:truncate">
              {filter.queue !== "all" ? filter.queue : "Queue"}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <div className="px-2 pt-1">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <Input
                  placeholder="Search queues..."
                  value={queueSearch}
                  onChange={(e) => setQueueSearch(e.target.value)}
                  className="pl-7 h-8 border-0 bg-transparent focus-visible:ring-0"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                />
              </div>
            </div>
            <DropdownMenuSeparator />
            <div className="max-h-50 overflow-y-auto">
              <DropdownMenuItem onSelect={() => filter.setQueue("all")}>
                All queues
              </DropdownMenuItem>
              <QueryView
                query={availableJobs}
                loading={<SkeletonList rows={3} leading="none" trailing={false} />}
                subject="the queues"
                compact
                empty={<p className="px-4 py-2 text-xs text-muted-foreground">No queues yet</p>}
              >
                {(names) =>
                  names.map((jobName) =>
                    jobName.toLowerCase().includes(queueSearch.toLowerCase()) ? (
                      <DropdownMenuItem key={jobName} onSelect={() => filter.setQueue(jobName)}>
                        {jobName}
                      </DropdownMenuItem>
                    ) : null,
                  )
                }
              </QueryView>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" />}>
            <CalendarIcon />
            <span className="sr-only lg:not-sr-only">
              {filter.preset !== "all"
                ? DATE_PRESETS.find((p) => p.value === filter.preset)?.label
                : "Date"}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {DATE_PRESETS.map(({ value, label }) => (
              <DropdownMenuItem key={value} onSelect={() => filter.setPreset(value)}>
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {filter.queue !== "all" && (
          <Badge variant="secondary" className="gap-1 whitespace-nowrap">
            {filter.queue}
            <X className="size-3 cursor-pointer" onClick={() => filter.setQueue("all")} />
          </Badge>
        )}
        {filter.hasActiveFilters && (
          <Button variant="ghost" onClick={filter.clear}>
            Clear
          </Button>
        )}
      </div>
    </div>
  );
}
