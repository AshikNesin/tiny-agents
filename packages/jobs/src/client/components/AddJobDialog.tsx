import { Button } from "@groot/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@groot/ui/dialog";
import { Field } from "@groot/ui/form";
import { jobsApi } from "@groot/jobs/client/api";
import { jobsKeys } from "@groot/jobs/client/queries";
import { formatJobId, parseJobData } from "@groot/jobs/client/utils";
import { useAction } from "@groot/shell/lib/feedback";
import { JobDataEditor } from "./JobDataEditor";
import { JobTypeSelect } from "./JobTypeSelect";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";

export function AddJobDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" />}>
        <Plus />
        <span className="sr-only lg:not-sr-only">Add job</span>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>New job</DialogTitle>
          <DialogDescription>Manually trigger a background job</DialogDescription>
        </DialogHeader>
        <AddJobForm onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function AddJobForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [data, setData] = useState("{}");

  const add = useAction(
    () => {
      if (!name) throw new Error("Please select a job name");
      return jobsApi.addJob(name, parseJobData(data));
    },
    {
      success: (jobId) => ({
        title: "Success",
        description: (
          <span>
            Job has been added to the queue.{" "}
            <Link to={`/jobs/${jobId}`} className="underline font-medium hover:text-foreground">
              View job ({formatJobId(jobId)})
            </Link>
          </span>
        ),
      }),
      errorTitle: "Error",
      fallback: "Failed to add job",
      invalidate: [jobsKeys.list, jobsKeys.stats],
      onSuccess: onDone,
    },
  );

  return (
    <>
      <DialogBody className="space-y-5">
        <Field label="Job type" htmlFor="job-name">
          <JobTypeSelect id="job-name" value={name} onChange={setName} />
        </Field>
        <Field
          label="Job data (JSON)"
          htmlFor="job-data"
          hint="The payload passed to the job handler."
        >
          <JobDataEditor value={data} onChange={setData} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button onClick={() => void add.run()} disabled={add.isPending}>
          Add job
        </Button>
      </DialogFooter>
    </>
  );
}
