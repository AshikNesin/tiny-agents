import { useEffect, useState } from "react";
import { Brain } from "lucide-react";
import { Markdown } from "../../lib/markdown";
import type { TimelineMessage } from "../../lib/chat-timeline";
import { useOwnerActions } from "../../lib/owner-actions";
import { isActive, viewOf } from "../../lib/tool-call-view";
import type { ChatToolCall } from "../../lib/chat-types";
import { workLine, type ToolLabelCatalog, type WorkLine } from "../../lib/tool-call-text";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "../ui/trace";
import { TypingIndicator } from "../ui/transcript-parts";
import { Message } from "../ui/message";
import { MessageEnter, MessageMeta, isFresh } from "./message-chrome";
import { ToolRow, ToolShot } from "./ToolRow";

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, [ticking, now]);
  return now;
}

function ThoughtRow({ text, running }: { text: string; running: boolean }) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? "running" : undefined}>
          <TraceIcon>
            <Brain />
          </TraceIcon>
          <TraceTitle>{running ? "Thinking…" : "Thought"}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="ml-0 border-l-0 pl-6">
        <p className="whitespace-pre-wrap">{text}</p>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function WorkTrace({
  line,
  steps,
  reasoning,
  running,
  labels,
  botName,
}: {
  line: WorkLine;
  steps: ChatToolCall[];
  reasoning?: string;
  running: boolean;
  labels: ToolLabelCatalog;
  botName: string;
}) {
  const lastShot = steps.findLast((call) => call.image);
  return (
    <TraceCollapsible data-testid="reply-work">
      <TraceCollapsibleTrigger>
        <TraceLine status={line.live ? "running" : undefined}>
          <TraceTitle>{line.title}</TraceTitle>
          {line.failed && (
            <TraceDescription className="text-destructive">{line.failed}</TraceDescription>
          )}
          {line.duration && <TraceDescription>· {line.duration}</TraceDescription>}
          {lastShot && <ToolShot callId={lastShot.id} />}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <div data-testid="work-steps" className="flex flex-col">
          {reasoning && <ThoughtRow text={reasoning} running={running} />}
          {steps.map((call, i) => (
            <ToolRow
              key={`${call.id}-${i}-${call.name}`}
              call={call}
              labels={labels}
              botName={botName}
            />
          ))}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

export function AssistantMessage({
  message,
  botName,
  labels,
}: {
  message: TimelineMessage;
  botName: string;
  labels: ToolLabelCatalog;
}) {
  const readOnly = !useOwnerActions();
  const streaming = message.status === "streaming";
  const calls = message.toolCalls ?? [];
  const isStep = (call: ChatToolCall) => !viewOf(call, { readOnly }).card;
  const cards = calls.filter((call) => !isStep(call));
  const hasText = message.text.trim().length > 0;
  const lead = hasText ? (message.leadCalls ?? 0) : calls.length;
  const before = calls.slice(0, lead).filter(isStep);
  const after = calls.slice(lead).filter(isStep);
  const now = useNow(streaming && (calls.length > 0 || Boolean(message.reasoning)));
  const startedAt = message.startedAt ?? message.createdAt;
  const thoughtAbove = before.length > 0 || after.length === 0;
  const reasoningAbove = thoughtAbove ? message.reasoning : undefined;
  const reasoningBelow = thoughtAbove ? undefined : message.reasoning;
  const beforeLine = workLine(
    {
      status: hasText ? "done" : message.status,
      toolCalls: before,
      reasoning: reasoningAbove,
      startedAt,
      createdAt: message.createdAt,
    },
    labels,
    now,
  );
  const afterLine = workLine(
    {
      status: message.status,
      toolCalls: after,
      reasoning: reasoningBelow,
      startedAt: streaming ? startedAt : message.createdAt,
      createdAt: message.createdAt,
    },
    labels,
    now,
  );
  const hasNotice =
    message.status === "error" || message.status === "stopped" || message.status === "unanswered";
  const trace = (line: WorkLine | null, steps: ChatToolCall[], reasoning?: string) =>
    line && (
      <WorkTrace
        line={line}
        steps={steps}
        reasoning={reasoning}
        running={streaming && !hasText}
        labels={labels}
        botName={botName}
      />
    );
  return (
    <Message className="group flex-col gap-2">
      {trace(beforeLine, before, reasoningAbove)}
      {(message.text || (hasNotice && !streaming)) && (
        <MessageEnter
          fresh={isFresh(message)}
          align="start"
          className="flex min-w-0 flex-col items-start gap-1"
        >
          <div data-slot="reply-card" data-variant="plain" className="chat-md max-w-full min-w-0">
            <Markdown streaming={streaming}>{message.text}</Markdown>
            {message.status === "error" && (
              <p className="text-destructive mt-1 text-xs">
                {message.error ?? "The model returned an error."}
              </p>
            )}
            {message.status === "stopped" && (
              <p className="text-muted-foreground mt-1 text-xs">Stopped</p>
            )}
            {message.status === "unanswered" && (
              <p className="text-destructive mt-1 text-xs">{message.error}</p>
            )}
          </div>
          {message.text && !streaming && (
            <MessageMeta text={message.text} at={message.createdAt || undefined} />
          )}
        </MessageEnter>
      )}
      {trace(afterLine, after, reasoningBelow)}
      {cards.map((call, i) => (
        <ToolRow
          key={`${call.id}-${i}-${call.name}`}
          call={call}
          labels={labels}
          botName={botName}
        />
      ))}
      {streaming && !message.text && !beforeLine && !cards.some(isActive) && <TypingIndicator />}
    </Message>
  );
}
