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
import { StepTitle, ToolRow, ToolShot, stepIcon } from "./ToolRow";

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, [ticking, now]);
  return now;
}

function thoughtPreview(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function ThoughtRow({
  text,
  running,
  duration,
  testId,
}: {
  text: string;
  running: boolean;
  duration?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const preview = thoughtPreview(text);
  const heading = running ? "Thinking…" : "Thought";
  return (
    <TraceCollapsible open={open} onOpenChange={setOpen} data-testid={testId}>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? "running" : undefined}>
          <TraceIcon>
            <Brain />
          </TraceIcon>
          <TraceTitle>
            <span>{heading}</span>
            {!open && preview && <span className="text-muted-foreground/70"> {preview}</span>}
          </TraceTitle>
          {duration && <TraceDescription>{duration}</TraceDescription>}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="pt-0.5 pb-1.5">
        <div
          data-testid={testId ? "work-steps" : undefined}
          className="max-h-96 overflow-auto overscroll-contain text-[13px] leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted-foreground select-text [scrollbar-width:thin]"
        >
          {text}
        </div>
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
  if (steps.length === 0 && reasoning) {
    return (
      <ThoughtRow
        text={reasoning}
        running={line.live}
        duration={line.duration}
        testId="reply-work"
      />
    );
  }
  if (steps.length === 1 && !reasoning && !line.live) {
    return (
      <div data-testid="reply-work">
        <ToolRow call={steps[0]!} labels={labels} botName={botName} />
      </div>
    );
  }
  const lastShot = steps.findLast((call) => call.image);
  return (
    <TraceCollapsible data-testid="reply-work">
      <TraceCollapsibleTrigger className="aria-expanded:mb-1 aria-expanded:rounded-none aria-expanded:border-b aria-expanded:border-border/50 aria-expanded:pb-1.5">
        <TraceLine status={line.live ? "running" : undefined}>
          {line.step ? (
            <>
              <TraceIcon>{stepIcon(line.step.name)}</TraceIcon>
              <StepTitle step={line.step} />
            </>
          ) : (
            <TraceTitle>{line.title}</TraceTitle>
          )}
          {line.failed && (
            <TraceDescription className="text-destructive">{line.failed}</TraceDescription>
          )}
          {line.duration && <TraceDescription>{line.duration}</TraceDescription>}
          {lastShot && <ToolShot callId={lastShot.id} />}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent className="ps-0 pt-0.5 pb-1">
        <div data-testid="work-steps" className="flex flex-col gap-0.5">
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
  const hasText = message.text.trim().length > 0;
  const lead = hasText ? (message.leadCalls ?? 0) : calls.length;
  const before = calls.slice(0, lead).filter(isStep);
  const after = calls.slice(lead).filter(isStep);
  const cardsBefore = calls.slice(0, lead).filter((call) => !isStep(call));
  const cards = calls.slice(lead).filter((call) => !isStep(call));
  const now = useNow(streaming && (calls.length > 0 || Boolean(message.reasoning)));
  const startedAt = message.startedAt ?? message.createdAt;
  const thoughtAbove = before.length > 0 || after.length <= 1;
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
  const cardRows = (list: ChatToolCall[]) =>
    list.map((call, i) => (
      <ToolRow key={`${call.id}-${i}-${call.name}`} call={call} labels={labels} botName={botName} />
    ));
  return (
    <Message className="group flex-col gap-2">
      {trace(beforeLine, before, reasoningAbove)}
      {hasText && cardRows(cardsBefore)}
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
      {cardRows(hasText ? cards : [...cardsBefore, ...cards])}
      {streaming &&
        !message.text &&
        !beforeLine &&
        !calls.some((call) => !isStep(call) && isActive(call)) && <TypingIndicator />}
    </Message>
  );
}
