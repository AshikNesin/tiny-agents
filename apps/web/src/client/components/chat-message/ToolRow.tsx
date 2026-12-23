import { createElement, type ReactNode, useRef, useState } from "react";
import {
  Ban,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Monitor,
  MousePointerClick,
  Pencil,
  ScanEye,
  Search,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { z } from "zod";
import { cn } from "@groot/ui/lib/utils";
import { gatedCall } from "@tiny-agents/agent/wire";
import { parseJson } from "@tiny-agents/std";
import type { ChatToolCall } from "../../lib/chat-types";
import { viewOf } from "../../lib/tool-call-view";
import { usePluginToolCard } from "../../lib/tool-cards";
import { codeArg } from "../../lib/tool-intent";
import {
  approvalNote,
  durationText,
  META_TOOLS,
  stepParts,
  type StepParts,
  type ToolLabelCatalog,
} from "../../lib/tool-call-text";
import { useOwnerActions } from "../../lib/owner-actions";
import { linkTarget } from "../../lib/link-target";
import { useToolImageUrl } from "../../lib/tool-images";
import { BotHandoff } from "../BotHandoff";
import { CodeHandoffCard } from "../../../core-plugins/t3code/web/public";
import { ArtifactCard } from "../../../core-plugins/artifacts/web/public";
import { HighlightedCode, MONO_DETAIL } from "./HighlightedCode";
import {
  Trace,
  TraceBadge,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "../ui/trace";
import { AskedQuestions, QuestionCard } from "../QuestionCard";
import {
  ApprovalCard,
  CredentialRequestCard,
  TakeoverCard,
  VaultApprovalCard,
} from "./decision-cards";

const STATUS_ICONS = { clock: <Clock />, ban: <Ban /> };

const STEP_ICONS: [RegExp, ReactNode][] = [
  [
    /^(browser|computer)_(click|fill|type|press|select|hover|drag|scroll|run|eval)|fill_secret|enter_code/,
    <MousePointerClick key="interact" />,
  ],
  [
    /^(browser|computer)_(snapshot|screenshot|console|network)|see_image|screenshot|snapshot/,
    <ScanEye key="observe" />,
  ],
  [/search/, <Search key="search" />],
  [/browser|web|http|fetch/, <Globe key="web" />],
  [/computer/, <Monitor key="computer" />],
  [/exec|process|code|terminal|command/, <Terminal key="run" />],
  [/write|edit|save|append|replace|patch/, <Pencil key="write" />],
  [/skill/, <Sparkles key="skill" />],
  [/read|view|get|list/, <Eye key="read" />],
  [/file|attachment|note|artifact|memory/, <FileText key="file" />],
];

export function stepIcon(name: string): ReactNode {
  return STEP_ICONS.find(([pattern]) => pattern.test(name))?.[1] ?? <Wrench />;
}

export function groupIcon(calls: readonly ChatToolCall[]): ReactNode {
  const effective = calls.map((call) => gatedCall(call).name);
  const primary = effective.find((name) => !META_TOOLS.has(name)) ?? effective[0] ?? "";
  return stepIcon(primary);
}

export function StepTitle({ step }: { step: StepParts }) {
  const lead = step.intent ?? step.label;
  return (
    <TraceTitle title={step.detail ? `${lead}\n${step.detail}` : lead}>
      <span className={step.intent ? "text-foreground/90" : undefined}>{lead}</span>
      {step.detail && (
        <>
          {" "}
          <span
            className={cn(
              step.intent ? "text-muted-foreground/70" : "text-foreground/90",
              step.code && "font-mono text-xs",
            )}
          >
            {step.detail}
          </span>
        </>
      )}
    </TraceTitle>
  );
}

function notJsonText(): null {
  return null;
}

function formatJsonText(raw: string): string | null {
  const trimmed = raw.trim();
  if (
    !(
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    )
  ) {
    return null;
  }
  try {
    const parsed = parseJson("Tool payload", trimmed, z.unknown());
    return JSON.stringify(parsed, null, 2);
  } catch {
    return notJsonText();
  }
}

function HighlightedJson({ value, className }: { value: string; className?: string }) {
  return <HighlightedCode value={value} lang="json" className={className} />;
}

function ArgValue({ value, lang }: { value: unknown; lang?: string }) {
  if (lang && typeof value === "string") {
    return <HighlightedCode value={value} lang={lang} className="mt-0.5 text-muted-foreground" />;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return <span className="text-info">{String(value)}</span>;
  }
  if (value === null || value === undefined) {
    return <span className="text-muted-foreground/70">null</span>;
  }
  if (typeof value === "string") {
    const json = formatJsonText(value);
    if (json !== null) {
      return <HighlightedJson value={json} className="mt-0.5 text-muted-foreground" />;
    }
    return <span className="text-foreground/90">{value}</span>;
  }
  return (
    <HighlightedJson
      value={JSON.stringify(value, null, 2)}
      className="mt-0.5 text-muted-foreground"
    />
  );
}

function ToolOutputBlock({ output, destructive }: { output: string; destructive: boolean }) {
  const formattedJson = destructive ? null : formatJsonText(output);
  if (formattedJson !== null) {
    return <HighlightedJson value={formattedJson} className="text-muted-foreground" />;
  }
  return (
    <pre
      className={cn(
        "max-h-72 overflow-auto overscroll-contain [scrollbar-width:thin]",
        MONO_DETAIL,
        destructive ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {output}
    </pre>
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
  variant = "card",
}: {
  call: ChatToolCall;
  labels: ToolLabelCatalog;
  botName: string;
  variant?: "card" | "inline";
}) {
  const actions = useOwnerActions();
  const pluginCard = usePluginToolCard()(call);
  const view = viewOf(call, { readOnly: !actions, pluginCard: pluginCard !== undefined });
  const contentRef = useRef<HTMLDivElement | null>(null);
  const effective = gatedCall(call);
  const argEntries = Object.entries(effective.args).filter(([, value]) => value !== undefined);
  const script = codeArg(effective);
  const hasExitCode = call.exitCode !== undefined && call.exitCode !== 0;
  const hasSources = Boolean(call.sources && call.sources.length > 0);
  const hasDetail = argEntries.length > 0 || Boolean(call.output) || hasExitCode || hasSources;
  const detail = hasDetail ? (
    <div className="flex min-w-0 flex-col gap-2">
      {argEntries.length > 0 && (
        <div className={cn("flex min-w-0 flex-col gap-0.5", MONO_DETAIL)}>
          {argEntries.map(([key, value]) => (
            <div key={key} className="min-w-0">
              <span className="text-muted-foreground">{key} </span>
              <ArgValue
                value={value}
                lang={script && script.text === value ? script.lang : undefined}
              />
            </div>
          ))}
        </div>
      )}
      {call.output && (
        <ToolOutputBlock output={call.output} destructive={view.phase === "failed"} />
      )}
      {hasExitCode && (
        <div className="font-mono text-xs text-destructive">exit {call.exitCode}</div>
      )}
      {hasSources && (
        <Trace>
          {call.sources!.map((source) => {
            const target = linkTarget(source.url, window.location.origin);
            const line = (
              <TraceLine className="text-xs">
                <TraceIcon>
                  <ExternalLink />
                </TraceIcon>
                <TraceTitle>{source.title}</TraceTitle>
              </TraceLine>
            );
            return target.kind === "text" ? (
              <TraceLine key={source.url} className="text-xs">
                {line}
              </TraceLine>
            ) : (
              <a
                key={source.url}
                href={target.href}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 rounded-md hover:text-foreground"
              >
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
            variant={variant}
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
            variant={variant}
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
    case "plugin":
      return pluginCard ? createElement(pluginCard.card, { call }) : null;
  }

  const step = stepParts(call, labels);
  const note = approvalNote(view.note, call.approval);
  const duration = durationText(call);
  const showErrorBadge = call.status === "error";
  const line = (
    <TraceLine status={view.trace}>
      <TraceIcon className={view.icon === "clock" ? "text-warning" : undefined}>
        {view.icon ? STATUS_ICONS[view.icon] : stepIcon(effective.name)}
      </TraceIcon>
      <StepTitle step={step} />
      {showErrorBadge && <TraceBadge variant="destructive">Error</TraceBadge>}
      {note !== undefined && (
        <TraceDescription className={view.phase === "failed" ? "text-destructive" : undefined}>
          {note}
        </TraceDescription>
      )}
      {duration !== undefined && <TraceDescription>{duration}</TraceDescription>}
    </TraceLine>
  );

  const row = (
    <Trace>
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
          <TraceCollapsibleContent>
            <div ref={contentRef}>{detail}</div>
          </TraceCollapsibleContent>
        </TraceCollapsible>
      ) : (
        <div className="py-0.5">{line}</div>
      )}
    </Trace>
  );
  return call.image ? (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">{row}</div>
      <ToolShot callId={call.id} link />
    </div>
  ) : (
    row
  );
}
