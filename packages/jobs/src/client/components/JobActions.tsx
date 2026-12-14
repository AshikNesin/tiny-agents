import { Button } from "@groot/ui/button";
import { allowedJobActions } from "../../lifecycle";
import { JOB_ACTION_UI } from "@groot/jobs/client/constants";
import type { Job } from "@groot/jobs/client/types";
import { useJobActions } from "@groot/jobs/client/useJobActions";

export function JobActions({ job, onDeleted }: { job: Job; onDeleted?: () => void }) {
  const { run } = useJobActions({ onDeleted });
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {allowedJobActions(job.state).map((action) => {
        const { label, icon: Icon, destructive } = JOB_ACTION_UI[action];
        return (
          <Button
            key={action}
            variant={destructive ? "ghost" : "outline"}
            size="sm"
            onClick={() => void run(action, job)}
            className={destructive ? "text-destructive hover:text-destructive" : undefined}
          >
            <Icon />
            {label}
          </Button>
        );
      })}
    </div>
  );
}
