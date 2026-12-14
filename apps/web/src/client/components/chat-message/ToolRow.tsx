import { type ReactNode, useRef, useState } from "react";
import {
  Ban,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Monitor,
  Pencil,
  Search,
  SquareTerminal,
  Wrench,
} from "lucide-react";
import type { ChatToolCall } from "../../lib/chat-types";
import { viewOf } from "../../lib/tool-call-view";
import {
  approvalNote,
  durationText,
  stepParts,
  type ToolLabelCatalog,
} from "../../lib/tool-call-text";
import { useOwnerActions } from "../../lib/owner-actions";
import { linkTarget } from "../../lib/link-target";
import { useToolImageUrl } from "../../lib/tool-images";
import { BotHandoff } from "../BotHandoff";
import { CodeHandoffCard } from "../CodeHandoffCard";
import { ArtifactCard } from "../artifacts/ArtifactCard";
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "../ui/code-block";
import { useHighlightedCode } from "../ui/hooks/use-highlighted-code";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "../ui/trace";
import { AskedQuestions, QuestionCard } from "../QuestionCard";
import { ApprovalCard, CredentialRequestCard, TakeoverCard, VaultApprovalCard } from "./tool-cards";

const STATUS_ICONS = { clock: <Clock />, ban: <Ban /> };

const STEP_ICONS: [RegExp, ReactNode][] = [
  [/search/, <Search key="search" />],
  [/browser|web|http|fetch/, <Globe key="web" />],
  [/computer/, <Monitor key="computer" />],
  [/exec|process|code|terminal/, <SquareTerminal key="run" />],
  [/write|edit|save|append|replace|patch/, <Pencil key="write" />],
  [/read|file|attachment|note|artifact|skill/, <FileText key="read" />],
];

function stepIcon(name: string): ReactNode {
  return STEP_ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? <Wrench />;
}

function ToolDetailBlock({
  title,
  value,
  destructive = false,
}: {
  title: string;
  value: string;
  destructive?: boolean;
}) {
  const lines = useHighlightedCode(value, "json");
  return (
    <CodeBlock size="sm" variant={destructive ? "destructive" : "default"}>
      <CodeBlockHeader>
        <CodeBlockTitle>{title}</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent
        wrap
        className="max-h-64 overflow-y-auto overscroll-contain [scrollbar-width:auto] [scrollbar-gutter:stable]"
      >
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

export function ToolShot({ callId, link = false }: { callId: string; link?: boolean }) {
  const url = useToolImageUrl();
  const [failed, setFailed] = useState(false);
  if (!url || failed) return null;
  const img = (
    <img
      src={url(callId)}
      alt="Screenshot"
      loading="lazy"
      onError={() => setFailed(true)}
      className="border-border h-6 w-10 shrink-0 rounded-sm border object-cover object-top"
    />
  );
  return link ? (
    <a
      href={url(callId)}
      target="_blank"
      rel="noreferrer"
      className="shrink-0"
      title="Open screenshot"
    >
      {img}
    </a>
  ) : (
    img
  );
}

export function ToolRow({
  call,
  labels,
  botName,
}: {
  call: ChatToolCall;
  labels: ToolLabelCatalog;
  botName: string;
}) {
  const actions = useOwnerActions();
  const view = viewOf(call, { readOnly: !actions });
  const contentRef = useRef<HTMLDivElement | null>(null);
  const argsJson = JSON.stringify(call.args, null, 2);
  const detail =
    call.output || argsJson !== "{}" ? (
      <div className="flex flex-col gap-2">
        {argsJson !== "{}" && <ToolDetailBlock title="Input" value={argsJson} />}
        {call.output && (
          <ToolDetailBlock
            title="Output"
            value={call.output}
            destructive={view.phase === "failed"}
          />
        )}
        {call.sources && call.sources.length > 0 && (
          <Trace>
            {call.sources.map((source) => {
              const target = linkTarget(source.url, window.location.origin);
              const line = (
                <TraceLine>
                  <TraceIcon>
                    <ExternalLink />
                  </TraceIcon>
                  <TraceTitle>{source.title}</TraceTitle>
                </TraceLine>
              );
              return target.kind === "text" ? (
                <TraceLine key={source.url}>{line}</TraceLine>
              ) : (
                <a key={source.url} href={target.href} target="_blank" rel="noreferrer">
                  {line}
                </a>
              );
            })}
          </Trace>
        )}
      </div>
    ) : null;

  switch (view.card) {
    case "vault-approval":
      return (
        <div data-waiting={view.anchor}>
          <VaultApprovalCard
            call={{ ...call, taskId: call.taskId!, vault: call.vault! }}
            actions={actions!}
            botName={botName}
          />
        </div>
      );
    case "approval":
      return (
        <div data-waiting={view.anchor}>
          <ApprovalCard
            call={{ ...call, taskId: call.taskId! }}
            labels={labels}
            actions={actions!}
            botName={botName}
          />
        </div>
      );
    case "credentials":
      return (
        <div data-waiting={view.anchor}>
          <CredentialRequestCard
            call={{ ...call, taskId: call.taskId!, credentials: call.credentials! }}
            botName={botName}
          />
        </div>
      );
    case "takeover":
      return (
        <div data-waiting={view.anchor}>
          <TakeoverCard
            call={{ ...call, takeover: call.takeover! }}
            actions={actions!}
            botName={botName}
          />
        </div>
      );
    case "question":
      return (
        <div data-waiting={view.anchor}>
          <QuestionCard
            call={{ ...call, taskId: call.taskId!, questions: call.questions! }}
            actions={actions!}
            botName={botName}
          />
        </div>
      );
    case "asked-questions":
      return <AskedQuestions call={call} note={view.note} />;
    case "bot-handoff":
      return <BotHandoff call={call} botName={botName} />;
    case "code-handoff":
      return <CodeHandoffCard handoff={call.code!} />;
    case "artifact":
      return <ArtifactCard call={{ ...call, artifact: call.artifact! }} />;
  }

  const { label, detail: summary } = stepParts(call, labels);
  const note = approvalNote(view.note, call.approval);
  const duration = durationText(call);
  const line = (
    <TraceLine status={view.trace}>
      <TraceIcon className={view.icon === "clock" ? "text-warning" : undefined}>
        {view.icon ? STATUS_ICONS[view.icon] : stepIcon(call.name)}
      </TraceIcon>
      <TraceTitle>
        {label}
        {summary && <> {summary}</>}
      </TraceTitle>
      {note !== undefined && <TraceDescription>{note}</TraceDescription>}
      {duration !== undefined && <TraceDescription>{duration}</TraceDescription>}
    </TraceLine>
  );

  const row = (
    <Trace className="gap-0">
      {detail ? (
        <TraceCollapsible
          onOpenChange={(open) => {
            if (!open) return;
            requestAnimationFrame(() =>
              contentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
            );
          }}
        >
          <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
          <TraceCollapsibleContent className="ml-0 border-l-0 pl-0">
            <div ref={contentRef}>{detail}</div>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      ) : (
        line
      )}
    </Trace>
  );
  return call.image ? (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">{row}</div>
      <ToolShot callId={call.id} link />
    </div>
  ) : (
    row
  );
}
