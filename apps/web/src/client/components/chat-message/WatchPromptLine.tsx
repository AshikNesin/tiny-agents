import { Eye } from "lucide-react";
import type { WatchPrompt } from "../../../shared/api/tasks";
import { Message } from "../ui/message";

export function WatchPromptLine({ watch }: { watch: WatchPrompt }) {
  const label = watch.kind === "hook" ? "Watch check · a webhook arrived" : "Watch check";
  return (
    <Message className="flex-col gap-1" data-testid="watch-prompt">
      <p className="text-muted-foreground flex items-center justify-center gap-1.5 py-1 text-xs">
        <Eye className="size-3.5" aria-hidden />
        <span>{label}</span>
      </p>
      {watch.kind === "hook" && (
        <details className="text-muted-foreground mx-auto max-w-[92%] text-xs md:max-w-[80%]">
          <summary className="cursor-pointer text-center">What it sent</summary>
          <pre className="bg-muted mt-1 rounded-lg p-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {watch.body}
          </pre>
        </details>
      )}
    </Message>
  );
}
