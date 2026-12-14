import { useEffect, useState } from "react";
import { Brain } from "lucide-react";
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
    <Message className="group flex-col gap-2">
      {line && (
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
      {cards.map((call, i) => (
        <ToolRow
          key={`${call.id}-${i}-${call.name}`}
          call={call}
          labels={labels}
          botName={botName}
        />
      ))}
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
      {streaming && !message.text && !line && !cards.some(isActive) && <TypingIndicator />}
    </Message>
  );
}
