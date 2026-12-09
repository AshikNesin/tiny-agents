import { useEffect, useState } from "react";
import { Markdown } from "../../lib/markdown";
import type { TimelineMessage } from "../../lib/chat-timeline";
import { useOwnerActions } from "../../lib/owner-actions";
import { isActive, viewOf } from "../../lib/tool-call-view";
import { workLine, type ToolLabelCatalog } from "../../lib/tool-call-text";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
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
          <TraceTitle>{running ? "Thinking…" : "Thought"}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <p className="whitespace-pre-wrap">{text}</p>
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
  const steps = calls.filter((call) => !viewOf(call, { readOnly }).card);
  const cards = calls.filter((call) => viewOf(call, { readOnly }).card);
  const now = useNow(streaming && (steps.length > 0 || Boolean(message.reasoning)));
  const line = workLine(
    {
      status: message.status,
      toolCalls: steps,
      reasoning: message.reasoning,
      startedAt: message.startedAt ?? message.createdAt,
      createdAt: message.createdAt,
    },
    labels,
    now,
  );
  const lastShot = steps.findLast((call) => call.image);
  const hasNotice =
    message.status === "error" || message.status === "stopped" || message.status === "unanswered";
  return (
    <Message className="group">
      <div className="min-w-0 flex-1">
        {line && (
          <TraceCollapsible className="mb-2" data-testid="reply-work">
            <TraceCollapsibleTrigger>
              <TraceLine status={line.live ? "running" : undefined}>
                <TraceTitle>{line.title}</TraceTitle>
                {line.failed && (
                  <TraceDescription className="text-destructive">{line.failed}</TraceDescription>
                )}
                {line.duration && <TraceDescription>{line.duration}</TraceDescription>}
                {lastShot && <ToolShot callId={lastShot.id} />}
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent className="ml-0 border-l-0 pl-0">
              <div
                data-testid="work-steps"
                className="border-border/60 divide-border/60 divide-y rounded-lg border *:px-3 *:py-1.5"
              >
                {message.reasoning && <ThoughtRow text={message.reasoning} running={streaming} />}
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
        )}
        {cards.length > 0 && (
          <div className="mb-2 space-y-1">
            {cards.map((call, i) => (
              <ToolRow
                key={`${call.id}-${i}-${call.name}`}
                call={call}
                labels={labels}
                botName={botName}
              />
            ))}
          </div>
        )}
        {(message.text || (hasNotice && !streaming)) && (
          <MessageEnter
            fresh={isFresh(message)}
            align="start"
            className="flex min-w-0 flex-col items-start gap-1"
          >
            <div
              data-slot="reply-card"
              data-variant="plain"
              className="chat-md min-w-0 max-w-full px-0.5 py-1 md:max-w-[88%]"
            >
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
        {streaming && !message.text && !line && !cards.some(isActive) && <TypingIndicator />}
      </div>
    </Message>
  );
}
