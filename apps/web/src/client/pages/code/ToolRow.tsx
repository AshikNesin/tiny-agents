import { Suspense, lazy } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Bot,
  Check,
  Circle,
  FileText,
  Globe,
  Pencil,
  Search,
  SquareTerminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { Markdown } from "../../lib/markdown";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "../../components/ui/trace";
import { threadPath, type ToolItem } from "../../lib/code/api";
import { describeTools, type ToolGroup } from "../../lib/code/transcript";
import { formatDuration } from "../../lib/format";
import { diffStats } from "./diff-stats";
import { Images, Output } from "./ToolOutput";
import type { TranscriptContext } from "./transcript-context";

const PatchView = lazy(() =>
  import("./UnifiedDiff").then((module) => ({ default: module.PatchView })),
);

export const failedTool = (call: ToolItem) =>
  call.status === "error" ||
  call.status === "denied" ||
  (call.exitCode !== undefined && call.exitCode !== 0);

function SubagentStatus({ working, failed }: { working: boolean; failed: boolean }) {
  if (working)
    return (
      <span
        className="bg-info size-1.5 shrink-0 animate-pulse rounded-full motion-reduce:animate-none"
        role="img"
        aria-label="Working"
      />
    );
  if (failed) return <span className="text-destructive shrink-0 text-xs">Failed</span>;
  return <span className="text-muted-foreground/70 shrink-0 text-xs">Done</span>;
}

function SubagentResult({
  result,
  live,
  failed,
}: {
  result: string;
  live?: boolean;
  failed: boolean;
}) {
  if (live || failed) {
    return <Output title={live ? "Output (live)" : "Output"} value={result} destructive={failed} />;
  }
  return (
    <div className="bg-muted/50 chat-md code-md max-h-96 min-w-0 overflow-y-auto overscroll-contain rounded-lg px-3 py-2">
      <Markdown>{result}</Markdown>
    </div>
  );
}

function subagentPrompt(call: ToolItem): string {
  const input = call.input && typeof call.input === "object" ? call.input : undefined;
  return input && "prompt" in input ? String((input as { prompt?: unknown }).prompt ?? "") : "";
}

function SubagentRow({ call, ctx }: { call: ToolItem; ctx: TranscriptContext }) {
  const child = call.child;
  const row = child ? ctx.rows.find((r) => r.id === child.threadId) : undefined;
  const prompt = subagentPrompt(call);
  const failed = failedTool(call);
  const working = Boolean(row?.working) || call.status === "running";
  const result = call.output?.trim() ?? "";
  const expandable = Boolean(prompt || result);
  const line = (
    <TraceLine status={working ? "running" : failed ? "error" : undefined}>
      <TraceIcon>
        <Bot />
      </TraceIcon>
      <TraceTitle>
        Subagent <span className={cn("ml-1", monoClass)}>{child?.title ?? call.summary}</span>
      </TraceTitle>
      <SubagentStatus working={working} failed={failed} />
    </TraceLine>
  );
  const link = child && (
    <Link
      to={threadPath(child.threadId)}
      className="text-muted-foreground hover:text-foreground flex shrink-0 items-center gap-0.5 text-xs"
    >
      Open
      <ArrowUpRight className="size-3" aria-hidden />
    </Link>
  );
  return (
    <div className="flex min-w-0 items-start gap-3" data-testid="code-subagent">
      <Trace className="min-w-0 flex-1">
        {expandable ? (
          <TraceCollapsible>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="space-y-2">
              {result && <SubagentResult result={result} live={call.live} failed={failed} />}
              {prompt && <Output title="Prompt" value={prompt} />}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          line
        )}
      </Trace>
      {link}
    </div>
  );
}

function TodoRow({ call }: { call: ToolItem }) {
  const input = call.input && typeof call.input === "object" ? call.input : undefined;
  const todos = Array.isArray((input as { todos?: unknown } | undefined)?.todos)
    ? ((input as { todos: Array<{ content?: unknown; status?: unknown }> }).todos ?? [])
    : [];
  if (todos.length === 0) return null;
  return (
    <ul className="text-muted-foreground space-y-0.5 text-sm" data-testid="code-todos">
      {todos.map((todo, i) => {
        const done = todo.status === "completed";
        const active = todo.status === "in_progress";
        return (
          <li key={`${i}:${String(todo.content ?? "")}`} className="flex min-h-6 items-start gap-2">
            {done ? (
              <Check className="mt-1 size-4 shrink-0" aria-label="Done" />
            ) : active ? (
              <span className="flex h-6 w-4 shrink-0 items-center justify-center">
                <span
                  className="bg-info size-1.5 animate-pulse rounded-full motion-reduce:animate-none"
                  role="img"
                  aria-label="In progress"
                />
              </span>
            ) : (
              <Circle className="mt-1 size-4 shrink-0 opacity-50" aria-hidden />
            )}
            <span
              className={cn(
                "py-0.5",
                done && "line-through opacity-70",
                active && "text-foreground",
              )}
            >
              {String(todo.content ?? "")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Note({ label, children }: { label?: string; children: string }) {
  return (
    <div className="border-border border-l-2 pl-3 text-sm">
      {label && <p className="text-muted-foreground text-xs">{label}</p>}
      <p className="whitespace-pre-wrap">{children}</p>
    </div>
  );
}

const TOOL_ICON: Partial<Record<ToolItem["tool"], LucideIcon>> = {
  bash: SquareTerminal,
  edit: Pencil,
  read: FileText,
  search: Search,
  browser: Globe,
  web: Globe,
};

export function ToolRow({ call, ctx }: { call: ToolItem; ctx: TranscriptContext }) {
  if (call.tool === "subagent") return <SubagentRow call={call} ctx={ctx} />;
  if (call.tool === "todo") return <TodoRow call={call} />;
  const input =
    call.input && typeof call.input === "object"
      ? (call.input as Record<string, unknown>)
      : undefined;
  if (call.tool === "message_user" && typeof input?.text === "string") {
    return <Note>{input.text}</Note>;
  }
  if (call.tool === "message_parent" && typeof input?.text === "string") {
    return <Note label="Report to the parent agent">{input.text}</Note>;
  }

  const stats = call.diff ? diffStats(call.diff.diff) : undefined;
  const argsJson =
    call.tool === "bash" || (call.tool === "edit" && call.diff) || input === undefined
      ? ""
      : JSON.stringify(call.input, null, 2);
  const command = call.tool === "bash" && typeof input?.command === "string" ? input.command : "";
  const failed = failedTool(call);
  const hasDetail = Boolean(command || argsJson || call.output || call.diff || call.images.length);

  const Icon = TOOL_ICON[call.tool] ?? Wrench;
  const line = (
    <TraceLine status={call.status === "running" ? "running" : failed ? "error" : undefined}>
      <TraceIcon>
        <Icon />
      </TraceIcon>
      <TraceTitle>
        {call.name}
        {call.summary && <span className={cn("ml-1.5", monoClass)}>{call.summary}</span>}
      </TraceTitle>
      {stats && (
        <TraceDescription>
          <span className="text-success">+{stats.additions}</span>{" "}
          <span className="text-destructive">−{stats.deletions}</span>
        </TraceDescription>
      )}
      {call.background && <TraceDescription>background</TraceDescription>}
      {call.status === "denied" && <TraceDescription>denied</TraceDescription>}
      {call.exitCode !== undefined && call.exitCode !== 0 && (
        <TraceDescription>exit {call.exitCode}</TraceDescription>
      )}
      {call.durationMs !== undefined && (
        <TraceDescription>{formatDuration(call.durationMs)}</TraceDescription>
      )}
    </TraceLine>
  );

  return (
    <div className="space-y-2">
      <Trace className="gap-1">
        {hasDetail ? (
          <TraceCollapsible defaultOpen={call.status === "running" && call.tool === "bash"}>
            <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="space-y-2">
              {command && <Output title="Command" value={command} />}
              {argsJson && argsJson !== "{}" && <Output title="Input" value={argsJson} />}
              {call.diff && (
                <div className="bg-muted/50 min-w-0 overflow-hidden rounded-lg">
                  <p className="text-muted-foreground truncate px-3 pt-2 pb-1 font-mono text-xs">
                    {call.diff.path}
                  </p>
                  <Suspense fallback={null}>
                    <PatchView
                      patch={call.diff.diff}
                      path={call.diff.path}
                      className="max-h-96 overflow-y-auto"
                    />
                  </Suspense>
                </div>
              )}
              {call.output && !call.diff && (
                <Output
                  title={call.live ? "Output (live)" : "Output"}
                  value={call.output}
                  destructive={failed}
                />
              )}
            </TraceCollapsibleContent>
          </TraceCollapsible>
        ) : (
          line
        )}
      </Trace>
      <Images assets={call.images} instanceId={ctx.instanceId} />
    </div>
  );
}

export function ToolGroupItems({ group, ctx }: { group: ToolGroup; ctx: TranscriptContext }) {
  return group.items.map((item) =>
    item.kind === "tool" ? (
      <ToolRow key={item.id} call={item} ctx={ctx} />
    ) : (
      <p key={item.id} className="text-muted-foreground/80 text-sm whitespace-pre-wrap">
        {item.text}
      </p>
    ),
  );
}

export function ToolGroupRow({ group, ctx }: { group: ToolGroup; ctx: TranscriptContext }) {
  const failed = group.tools.filter(failedTool).length;
  const duration = group.tools.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  return (
    <Trace data-testid="code-tool-group">
      <TraceCollapsible>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>{describeTools(group.tools)}</TraceTitle>
            {failed > 0 && (
              <TraceDescription className="text-destructive">· {failed} failed</TraceDescription>
            )}
            {duration > 0 && <TraceDescription>{formatDuration(duration)}</TraceDescription>}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent className="space-y-1">
          <ToolGroupItems group={group} ctx={ctx} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
