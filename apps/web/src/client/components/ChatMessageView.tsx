import dayjs from "dayjs";
import type { TimelineMessage } from "../lib/chat-timeline";
import { NO_TOOL_LABELS, type ToolLabelCatalog } from "../lib/tool-call-text";
import { ownerText } from "../lib/attachment-notes";
import { stripPeerEnvelope } from "@tiny-agents/agent/peer-envelope";
import { AssistantMessage } from "./chat-message/AssistantMessage";
import { PeerCard } from "./chat-message/PeerCard";
import { TaskReportMessage, taskReportOf } from "./chat-message/TaskReport";
import { UserMessage } from "./chat-message/UserMessage";
import { WatchPromptLine } from "./chat-message/WatchPromptLine";

export { PeerIncomingCard } from "./chat-message/PeerCard";

export interface ChatMessageViewProps {
  message: TimelineMessage;
  botName: string;
  labels?: ToolLabelCatalog;
}

function resetTime(at: number): { short: string; full: string; iso: string } {
  const d = dayjs(at);
  return {
    short: d.format("h:mm A"),
    full: d.format("MMM D, YYYY · h:mm A"),
    iso: d.toISOString(),
  };
}

export function ChatMessageView({
  message,
  botName,
  labels = NO_TOOL_LABELS,
}: ChatMessageViewProps) {
  if (message.role === "marker") {
    if (message.marker === "reset") {
      const stamp = message.createdAt > 0 ? resetTime(message.createdAt) : undefined;
      return (
        <div
          className="text-muted-foreground/75 my-2 flex items-center gap-3 text-[11px] select-none"
          role="separator"
          aria-label={stamp ? `Context reset at ${stamp.short}` : "Context reset"}
          data-testid="context-reset-divider"
        >
          <div className="border-border/70 grow border-t" />
          <span className="inline-flex shrink-0 items-center gap-1.5 font-normal">
            <span>Context reset</span>
            {stamp && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={stamp.iso} title={stamp.full} className="tabular-nums">
                  {stamp.short}
                </time>
              </>
            )}
          </span>
          <div className="border-border/70 grow border-t" />
        </div>
      );
    }
    return (
      <div
        className="text-muted-foreground/70 flex items-center gap-3 text-[11px]"
        role="separator"
      >
        <div className="border-border grow border-t" />
        Earlier messages summarized
        <div className="border-border grow border-t" />
      </div>
    );
  }

  if (message.role === "user" && message.watch) return <WatchPromptLine watch={message.watch} />;

  if (message.role === "user") {
    const failed = message.status === "unanswered";
    const peer = message.peer;
    if (peer) {
      return (
        <PeerCard
          peer={peer}
          text={stripPeerEnvelope(message.text)}
          author={message.author}
          failed={failed}
          error={message.error}
          streaming={message.status === "streaming"}
        />
      );
    }
    const text = ownerText(message.text, Boolean(message.attachments?.length));
    return <UserMessage message={message} text={text} failed={failed} />;
  }

  const report = taskReportOf(message);
  if (report) return <TaskReportMessage report={report} at={message.createdAt} />;

  return <AssistantMessage message={message} botName={botName} labels={labels} />;
}
