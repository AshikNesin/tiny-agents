import { Archive, ChevronDown, Eye, GitMerge, GitPullRequest, Upload } from "lucide-react";
import { Button } from "@groot/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { Kbd } from "../../components/keys";
import { nextSteps, pullStage, type NextStep, type NextStepId } from "../../lib/code/pull-stage";
import { useThreadPulls } from "../../lib/code/use-thread-pulls";

const ICON: Record<NextStepId, typeof Archive> = {
  "create-pr": Upload,
  push: Upload,
  "push-main": Upload,
  merge: GitMerge,
  review: Eye,
  "open-pr": GitPullRequest,
  archive: Archive,
};

const KEY: Partial<Record<NextStepId, string>> = { "create-pr": "P", push: "P", merge: "M" };

export type NextStepsPlace = "bar" | "header";

export function NextSteps({
  threadId,
  onStep,
  place = "bar",
}: {
  threadId: string;
  onStep(step: NextStepId): void;
  place?: NextStepsPlace;
}) {
  const { view } = useThreadPulls(threadId, { fresh: false });
  const steps = view ? nextSteps(pullStage(view)) : [];
  if (steps.length === 0) return null;
  if (place === "header") return <SplitStep steps={steps} onStep={onStep} />;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1" data-testid="code-next-steps">
      {steps.map((step) => {
        const Icon = ICON[step.id];
        const key = KEY[step.id];
        return (
          <Button
            key={step.id}
            size="sm"
            variant={step.primary ? "default" : "outline"}
            onClick={() => onStep(step.id)}
          >
            <Icon />
            {step.label}
            {key && <Kbd keys={key} className="ml-0.5" />}
          </Button>
        );
      })}
    </div>
  );
}

function SplitStep({ steps, onStep }: { steps: NextStep[]; onStep(step: NextStepId): void }) {
  const lead = steps.find((step) => step.primary) ?? steps[0]!;
  const rest = steps.filter((step) => step !== lead);
  const Icon = ICON[lead.id];
  const variant = lead.primary ? "default" : "outline";
  return (
    <div className="flex shrink-0 items-center" data-testid="code-next-steps">
      <Button
        size="xs"
        variant={variant}
        className={rest.length > 0 ? "rounded-r-none" : undefined}
        onClick={() => onStep(lead.id)}
        title={KEY[lead.id] ? `${lead.label} (⇧${KEY[lead.id]})` : lead.label}
      >
        <Icon />
        {lead.label}
      </Button>
      {rest.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                size="icon-xs"
                variant={variant}
                className="rounded-l-none border-l border-l-current/20"
                aria-label="More next steps"
              />
            }
          >
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {rest.map((step) => {
              const StepIcon = ICON[step.id];
              return (
                <DropdownMenuItem key={step.id} onSelect={() => onStep(step.id)}>
                  <StepIcon />
                  {step.label}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
