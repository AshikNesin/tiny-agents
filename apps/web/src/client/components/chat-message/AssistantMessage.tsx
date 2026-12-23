import { oneLine } from "@tiny-agents/std";
import { useEffect, useState, type ReactNode } from "react";
import { Brain, ChevronRightIcon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@groot/ui/collapsible";
import { Markdown } from "../../lib/markdown";
import type { TimelineMessage, TimelineRound } from "../../lib/chat-timeline";
import { formatDuration } from "../../lib/format";
import { useOwnerActions } from "../../lib/owner-actions";
import { isActive, viewOf } from "../../lib/tool-call-view";
import { usePluginToolCard } from "../../lib/tool-cards";
import type { ChatToolCall } from "../../lib/chat-types";
import { workedMs, workLine, type ToolLabelCatalog, type WorkLine } from "../../lib/tool-call-text";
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
import { StepTitle, ToolRow, ToolShot, groupIcon, stepIcon } from "./ToolRow";

function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000 - (Date.now() % 1000));
    return () => window.clearTimeout(timer);
  }, [ticking, now]);
  return now;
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
  const preview = oneLine(text);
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
          className="max-h-96 overflow-auto overscroll-contain text-ui leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted-foreground select-text [scrollbar-width:thin]"
        >
          {text}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function TimelineStepItem({
  connectFromAbove,
  connectToBelow,
  children,
}: {
  connectFromAbove: boolean;
  connectToBelow: boolean;
  children: ReactNode;
}) {
  return (
    <div className="relative min-w-0">
      {connectFromAbove && (
        <span
          aria-hidden="true"
          data-line="true"
          className="bg-border pointer-events-none absolute -top-1.5 left-3 h-2 w-px -translate-x-1/2"
        />
      )}
      {connectToBelow && (
        <span
          aria-hidden="true"
          data-line="true"
          className="bg-border pointer-events-none absolute top-6 -bottom-0.5 left-3 w-px -translate-x-1/2"
        />
      )}
      {children}
    </div>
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
  const rows: { key: string; node: ReactNode }[] = [
    ...(reasoning
      ? [{ key: "thought", node: <ThoughtRow text={reasoning} running={running} /> }]
      : []),
    ...steps.map((call, i) => ({
      key: `${call.id}-${i}-${call.name}`,
      node: <ToolRow call={call} labels={labels} botName={botName} />,
    })),
  ];
  return (
    <TraceCollapsible data-testid="reply-work">
      <TraceCollapsibleTrigger>
        <TraceLine status={line.live ? "running" : undefined}>
          {line.step ? (
            <>
              <TraceIcon>{stepIcon(line.step.name)}</TraceIcon>
              <StepTitle step={line.step} />
            </>
          ) : (
            <>
              <TraceIcon>{groupIcon(steps)}</TraceIcon>
              <TraceTitle>{line.title}</TraceTitle>
            </>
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
          {rows.map((row, index) => (
            <TimelineStepItem
              key={row.key}
              connectFromAbove={index === 0}
              connectToBelow={index < rows.length - 1}
            >
              {row.node}
            </TimelineStepItem>
          ))}
        </div>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

type RunSegment =
  | {
      kind: "work";
      key: string;
      steps: ChatToolCall[];
      reasoning?: string;
      status: string;
      startedAt: number;
      createdAt: number;
      running: boolean;
    }
  | { kind: "prose"; key: string; text: string; streaming: boolean; replyCard: boolean }
  | { kind: "cards"; key: string; calls: ChatToolCall[] };

function pushWorkSegment(
  segments: RunSegment[],
  next: Omit<Extract<RunSegment, { kind: "work" }>, "kind">,
) {
  if (next.steps.length === 0 && !next.reasoning) return;
  const prev = segments.at(-1);
  if (prev?.kind === "work" && !prev.reasoning && !next.reasoning) {
    prev.steps = [...prev.steps, ...next.steps];
    prev.status = next.status;
    prev.createdAt = next.createdAt;
    prev.running = next.running;
    return;
  }
  segments.push({ kind: "work", ...next });
}

function buildRunSegments(
  rounds: readonly TimelineRound[],
  options: {
    readOnly: boolean;
    pluginCard: ReturnType<typeof usePluginToolCard>;
    streaming: boolean;
    turnStartedAt: number;
    markLastProseAsCard: boolean;
  },
): RunSegment[] {
  const { readOnly, pluginCard, streaming, turnStartedAt, markLastProseAsCard } = options;
  const isStep = (call: ChatToolCall) =>
    !viewOf(call, { readOnly, pluginCard: pluginCard(call) !== undefined }).card;
  const isWaitingCard = (call: ChatToolCall) => viewOf(call, { readOnly }).waitingOn !== undefined;
  const isExecuting = (call: ChatToolCall) => {
    const { phase } = viewOf(call, { readOnly });
    return phase === "running" || phase === "pending";
  };
  const segments: RunSegment[] = [];
  rounds.forEach((round, index) => {
    const isLast = index === rounds.length - 1;
    const calls = round.toolCalls ?? [];
    const roundWorking = (streaming && isLast) || calls.some(isExecuting);
    const roundStatus = roundWorking ? "streaming" : "done";
    const startedAt = index === 0 ? turnStartedAt : round.createdAt;
    const steps = calls.filter(isStep);
    const cards = calls.filter((call) => !isStep(call) && !isWaitingCard(call));
    const hasText = round.text.trim().length > 0;
    if (hasText) {
      if (round.reasoning) {
        pushWorkSegment(segments, {
          key: `${round.id}:thought`,
          steps: [],
          reasoning: round.reasoning,
          status: "done",
          startedAt,
          createdAt: round.createdAt,
          running: false,
        });
      }
      segments.push({
        kind: "prose",
        key: `${round.id}:prose`,
        text: round.text,
        streaming: streaming && isLast,
        replyCard: false,
      });
      pushWorkSegment(segments, {
        key: `${round.id}:work`,
        steps,
        status: roundStatus,
        startedAt: roundWorking ? turnStartedAt : round.createdAt,
        createdAt: round.createdAt,
        running: false,
      });
    } else {
      pushWorkSegment(segments, {
        key: `${round.id}:work`,
        steps,
        reasoning: round.reasoning,
        status: roundStatus,
        startedAt: roundWorking ? turnStartedAt : startedAt,
        createdAt: round.createdAt,
        running: roundWorking,
      });
    }
    if (cards.length > 0) {
      segments.push({ kind: "cards", key: `${round.id}:cards`, calls: cards });
    }
  });
  if (markLastProseAsCard) {
    const lastProse = segments.findLast((segment) => segment.kind === "prose");
    if (lastProse?.kind === "prose") lastProse.replyCard = true;
  }
  return segments;
}

function runDurationLabel(
  rounds: readonly TimelineRound[],
  startedAt: number,
  createdAt: number,
  streaming: boolean,
  now: number,
): string {
  if (streaming) {
    return `Working for ${formatDuration(Math.max(0, now - startedAt), { precision: "seconds" })}`;
  }
  const allCalls = rounds.flatMap((round) => round.toolCalls ?? []);
  const elapsed = workedMs(allCalls, startedAt, createdAt);
  return elapsed > 0 ? `Worked for ${formatDuration(elapsed)}` : "Worked";
}

function NarratedRunMessage({
  message,
  rounds,
  botName,
  labels,
  readOnly,
}: {
  message: TimelineMessage;
  rounds: readonly TimelineRound[];
  botName: string;
  labels: ToolLabelCatalog;
  readOnly: boolean;
}) {
  const pluginCard = usePluginToolCard();
  const streaming = message.status === "streaming";
  const allCalls = rounds.flatMap((round) => round.toolCalls ?? []);
  const executing = allCalls.some((call) => {
    const { phase } = viewOf(call, { readOnly });
    return phase === "running" || phase === "pending";
  });
  const working = streaming || executing;
  const waitingCards = allCalls.filter(
    (call) => viewOf(call, { readOnly }).waitingOn !== undefined,
  );
  const startedAt = message.startedAt ?? rounds[0]!.createdAt;
  const now = useNow(working);
  const [open, setOpen] = useState(true);
  const lastRound = rounds[rounds.length - 1]!;
  const hasConcludingAnswer =
    !working &&
    waitingCards.length === 0 &&
    lastRound.text.trim().length > 0 &&
    (lastRound.toolCalls?.length ?? 0) === 0;
  const foldedRounds = hasConcludingAnswer ? rounds.slice(0, -1) : rounds;
  const segments = buildRunSegments(foldedRounds, {
    readOnly,
    pluginCard,
    streaming,
    turnStartedAt: startedAt,
    markLastProseAsCard: !hasConcludingAnswer,
  });
  const conclusionThought = hasConcludingAnswer ? lastRound.reasoning : undefined;
  const hasNotice =
    message.status === "error" || message.status === "stopped" || message.status === "unanswered";
  const copyText =
    (hasConcludingAnswer ? lastRound.text : undefined) ??
    rounds.findLast((round) => round.text.trim().length > 0)?.text ??
    "";
  const heading = runDurationLabel(rounds, startedAt, message.createdAt, working, now);

  return (
    <Message className="group flex-col gap-2">
      <Collapsible open={open} onOpenChange={setOpen} className="flex w-full min-w-0 flex-col">
        <CollapsibleTrigger
          data-testid="run-fold"
          className="group/run-fold text-muted-foreground hover:text-foreground focus-visible:ring-ring flex min-h-6 w-fit max-w-full cursor-pointer items-center gap-1 rounded-md py-0.5 text-ui tabular-nums outline-none select-none focus-visible:ring-2"
        >
          <span className={working ? "shimmer-text" : undefined}>{heading}</span>
          <ChevronRightIcon className="text-muted-foreground/70 size-3.5 shrink-0 transition-transform duration-150 group-aria-expanded/run-fold:rotate-90" />
        </CollapsibleTrigger>
        <CollapsibleContent className="min-w-0 overflow-hidden [--radix-accordion-content-height:var(--collapsible-panel-height)] data-open:animate-accordion-down data-closed:animate-accordion-up">
          <div className="flex min-w-0 flex-col gap-2 pt-1.5">
            {segments.map((segment) => {
              if (segment.kind === "prose") {
                return (
                  <div
                    key={segment.key}
                    data-slot={segment.replyCard ? "reply-card" : undefined}
                    data-variant={segment.replyCard ? "plain" : undefined}
                    className="chat-md max-w-full min-w-0"
                  >
                    <Markdown streaming={segment.streaming}>{segment.text}</Markdown>
                  </div>
                );
              }
              if (segment.kind === "cards") {
                return segment.calls.map((call, i) => (
                  <ToolRow
                    key={`${segment.key}-${call.id}-${i}`}
                    call={call}
                    labels={labels}
                    botName={botName}
                  />
                ));
              }
              const line = workLine(
                {
                  status: segment.status,
                  toolCalls: segment.steps,
                  reasoning: segment.reasoning,
                  startedAt: segment.startedAt,
                  createdAt: segment.createdAt,
                },
                labels,
                now,
              );
              return (
                line && (
                  <WorkTrace
                    key={segment.key}
                    line={line}
                    steps={segment.steps}
                    reasoning={segment.reasoning}
                    running={segment.running}
                    labels={labels}
                    botName={botName}
                  />
                )
              );
            })}
          </div>
        </CollapsibleContent>
      </Collapsible>
      {waitingCards.map((call, i) => (
        <ToolRow key={`waiting-${call.id}-${i}`} call={call} labels={labels} botName={botName} />
      ))}
      {conclusionThought && (
        <ThoughtRow text={conclusionThought} running={false} testId="reply-work" />
      )}
      {(hasConcludingAnswer || (hasNotice && !working)) && (
        <MessageEnter
          fresh={isFresh(message)}
          align="start"
          className="flex min-w-0 flex-col items-start gap-1"
        >
          <div data-slot="reply-card" data-variant="plain" className="chat-md max-w-full min-w-0">
            {hasConcludingAnswer && <Markdown streaming={false}>{lastRound.text}</Markdown>}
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
        </MessageEnter>
      )}
      {copyText && !working && waitingCards.length === 0 && (
        <MessageMeta text={copyText} at={message.createdAt || undefined} />
      )}
    </Message>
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
  const rounds = message.rounds;
  const hasNarratedRounds = Boolean(
    rounds && rounds.length >= 2 && rounds.slice(0, -1).some((r) => r.text.trim().length > 0),
  );
  if (hasNarratedRounds && rounds) {
    return (
      <NarratedRunMessage
        message={message}
        rounds={rounds}
        botName={botName}
        labels={labels}
        readOnly={readOnly}
      />
    );
  }
  return <SingleTurnAssistantMessage message={message} botName={botName} labels={labels} />;
}

function SingleTurnAssistantMessage({
  message,
  botName,
  labels,
}: {
  message: TimelineMessage;
  botName: string;
  labels: ToolLabelCatalog;
}) {
  const readOnly = !useOwnerActions();
  const pluginCard = usePluginToolCard();
  const streaming = message.status === "streaming";
  const calls = message.toolCalls ?? [];
  const isStep = (call: ChatToolCall) =>
    !viewOf(call, { readOnly, pluginCard: pluginCard(call) !== undefined }).card;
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
