import { Eye } from "lucide-react";
import type { WatchPrompt } from "../../../core-plugins/tasks/contract";
import { Message } from "../ui/message";

export function WatchPromptLine({ watch }: { watch: WatchPrompt }) {
  const label = watch.kind === "hook" ? "Watch check · a webhook arrived" : "Watch check";
  return (
    <Message className="flex-col gap-1" data-testid="watch-prompt">
      <p className="text-muted-foreground/70 flex items-center justify-center gap-1.5 text-2xs">
        <Eye className="size-3" aria-hidden />
        <span>{label}</span>
      </p>
      {watch.kind === "hook" && (
        <details className="text-muted-foreground mx-auto max-w-4/5 text-xs">
          <summary className="cursor-pointer text-center">What it sent</summary>
          <pre className="bg-muted/50 border-border mt-1 rounded-lg border p-3 font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
            {watch.body}
          </pre>
        </details>
      )}
    </Message>
  );
}
