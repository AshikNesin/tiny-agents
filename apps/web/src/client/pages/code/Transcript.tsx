import { Copy, Pencil, RotateCcw } from "lucide-react";
import { Button, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { Markdown } from "../../lib/markdown";
import { TypingIndicator } from "../../components/ui/transcript-parts";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
} from "../../components/ui/trace";
import type { RecoveryAction, TranscriptItem } from "../../lib/code/api";
import { describeTools, type DisplayItem, type WorkFold } from "../../lib/code/transcript";
import { formatCost, formatDuration } from "../../lib/format";
import { RequestRow } from "./RequestRow";
import { copy } from "./ToolOutput";
import { ToolGroupItems, ToolGroupRow, ToolRow, failedTool } from "./ToolRow";
import type { TranscriptActions, TranscriptContext } from "./transcript-context";
import { Attachments, UserText } from "./UserMessage";

function WorkFoldRow({
  fold,
  ctx,
  actions,
}: {
  fold: WorkFold;
  ctx: TranscriptContext;
  actions: TranscriptActions;
}) {
  const tools = fold.items.flatMap((item) =>
    item.kind === "tool" ? [item] : item.kind === "tool-group" ? item.tools : [],
  );
  const failed = tools.filter(failedTool).length;
  const took = fold.durationMs !== undefined ? formatDuration(fold.durationMs) : undefined;
  const label = [
    ...(tools.length > 0 ? [describeTools(tools), took] : [took ? `Worked for ${took}` : "Worked"]),
    fold.costUsd !== undefined ? formatCost(fold.costUsd) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Trace data-testid="code-work">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>{label}</TraceTitle>
            {failed > 0 && (
              <TraceDescription className="text-destructive">· {failed} failed</TraceDescription>
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="flex flex-col gap-3">
          {fold.items.map((item) =>
            item.kind === "tool-group" ? (
              <div key={item.id} className="space-y-1">
                <ToolGroupItems group={item} ctx={ctx} />
              </div>
            ) : (
              <TranscriptRow
                key={item.id}
                item={item}
                ctx={ctx}
                actions={actions}
                isLastNotice={false}
              />
            ),
          )}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function Notice({
  item,
  actions,
  isLast,
}: {
  item: Extract<TranscriptItem, { kind: "notice" }>;
  actions: TranscriptActions;
  isLast: boolean;
}) {
  const can = (action: RecoveryAction) => isLast && actions.recovery.includes(action);
  return (
    <div
      className={cn(
        "flex items-start gap-2 text-sm",
        item.level === "error" && "text-destructive",
        item.level === "warning" && "text-warning",
        item.level === "info" && "text-muted-foreground",
      )}
    >
      <span className="min-w-0 flex-1 whitespace-pre-wrap">
        {item.text}
        {item.code === "usage_limit" && item.resetsAt && (
          <span className="text-muted-foreground block text-xs">
            Resets {new Date(item.resetsAt).toLocaleString()}
          </span>
        )}
      </span>
      {item.retryable && can("retry") && (
        <Button size="xs" variant="outline" onClick={() => actions.recover("retry")}>
          Retry
        </Button>
      )}
      {item.refusal && can("continue") && (
        <Button size="xs" variant="outline" onClick={() => actions.recover("continue")}>
          Try another model
        </Button>
      )}
    </div>
  );
}

export function TranscriptRow({
  item,
  ctx,
  actions,
  isLastNotice,
}: {
  item: DisplayItem;
  ctx: TranscriptContext;
  actions: TranscriptActions;
  isLastNotice: boolean;
}) {
  switch (item.kind) {
    case "user":
      return (
        <div className="group/user flex flex-col items-end gap-1">
          <UserText text={item.text} />
          <Attachments assets={item.attachments} instanceId={ctx.instanceId} />
          <div className="text-muted-foreground -mb-5 flex gap-0.5 md:opacity-0 md:group-focus-within/user:opacity-100 md:group-hover/user:opacity-100">
            <Button
              size="icon-xs"
              variant="ghost"
              onClick={() => copy(item.text)}
              aria-label="Copy message"
            >
              <Copy />
            </Button>
            {actions.rewind?.turns.has(item.id) && (
              <>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => actions.rewind?.edit(item.id)}
                  aria-label="Edit this message and run again"
                  title="Edit and run again (files go back to before this turn)"
                >
                  <Pencil />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => actions.rewind?.retry(item.id)}
                  aria-label="Run this turn again"
                  title="Run this turn again"
                >
                  <RotateCcw />
                </Button>
              </>
            )}
          </div>
        </div>
      );
    case "assistant":
      return (
        <div className="chat-md min-w-0">
          <Markdown>{item.text}</Markdown>
        </div>
      );
    case "thinking":
      return (
        <Trace>
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine>
                <TraceTitle>Thinking</TraceTitle>
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <p className="text-muted-foreground text-sm whitespace-pre-wrap">{item.text}</p>
            </TraceCollapsibleContent>
          </TraceCollapsible>
        </Trace>
      );
    case "report":
      return (
        <div className="border-border min-w-0 border-l-2 pl-3">
          <p className="text-muted-foreground text-xs">
            Subagent <span className={monoClass}>{item.from}</span> reported
          </p>
          <div className="chat-md min-w-0">
            <Markdown>{item.text}</Markdown>
          </div>
        </div>
      );
    case "job":
      return (
        <p
          className={cn(
            "text-sm whitespace-pre-wrap",
            item.exitCode ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {item.text}
        </p>
      );
    case "notice":
      return <Notice item={item} actions={actions} isLast={isLastNotice} />;
    case "turn": {
      const parts = [
        item.durationMs !== undefined ? `Worked for ${formatDuration(item.durationMs)}` : "Done",
        item.costUsd !== undefined ? formatCost(item.costUsd) : undefined,
      ].filter(Boolean);
      return (
        <p className="text-muted-foreground/70 text-xs" data-testid="turn-divider">
          {parts.join(" · ")}
        </p>
      );
    }
    case "request":
      return <RequestRow item={item} actions={actions} />;
    case "tool":
      return <ToolRow call={item} ctx={ctx} />;
    case "tool-group":
      return <ToolGroupRow group={item} ctx={ctx} />;
    case "work":
      return <WorkFoldRow fold={item} ctx={ctx} actions={actions} />;
  }
}

export function StreamingTail({ text, thinking }: { text: string; thinking: string }) {
  if (text) {
    return (
      <div className="chat-md min-w-0">
        <Markdown streaming>{text}</Markdown>
      </div>
    );
  }
  if (thinking) {
    return (
      <p className="text-muted-foreground line-clamp-3 text-sm whitespace-pre-wrap">{thinking}</p>
    );
  }
  return <TypingIndicator label="working" />;
}
