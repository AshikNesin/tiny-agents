import { Link } from "react-router-dom";
import { ArrowUpRight, Code2 } from "lucide-react";
import { Button, monoClass } from "@groot/ui";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import { shortPath, threadPath } from "../lib/code/api";
import type { ChatToolCall } from "../lib/chat-types";
import { useCodeStore } from "../store/code";

export function CodeHandoffCard({ handoff }: { handoff: NonNullable<ChatToolCall["code"]> }) {
  const threadId = handoff.threadId;
  const row = useCodeStore((s) => s.threads?.find((t) => t.id === threadId));
  const title = row?.title || handoff.title || threadId;
  const working = row?.working;
  return (
    <Card
      className="w-full max-w-xl flex-row items-center gap-3 rounded-2xl border border-border px-4 py-3 ring-0"
      data-testid="code-handoff"
    >
      <Code2 className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm">
          <span className="text-muted-foreground shrink-0">{handoff.harness}</span>
          <span className="truncate font-medium">{title}</span>
        </p>
        <p className="text-muted-foreground flex items-center gap-1.5 truncate text-xs">
          {row && (
            <span
              className={cn("size-1.5 shrink-0 rounded-full", working ? "bg-info" : "bg-success")}
              aria-hidden
            />
          )}
          <span className={cn("truncate", monoClass)}>
            {working ? "working" : row ? "idle" : "started"}
            {handoff.cwd ? ` · ${shortPath(handoff.cwd)}` : ""}
          </span>
        </p>
      </div>
      <Button size="sm" variant="outline" render={<Link to={threadPath(threadId)} />}>
        Open the code run
        <ArrowUpRight />
      </Button>
    </Card>
  );
}
