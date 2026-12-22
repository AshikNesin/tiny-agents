import { oneLine } from "@tiny-agents/std";
import { useState } from "react";
import { ArrowLeftRight, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@groot/ui/dialog";
import { cn } from "@groot/ui/lib/utils";
import type { ChatToolCall } from "../lib/chat-types";
import { formatDuration } from "../lib/format";
import { viewOf, type ToolPhase } from "../lib/tool-call-view";

const ENDED: Partial<Record<ChatToolCall["status"], string>> = {
  denied: "Blocked message to",
  aborted: "Stopped messaging",
  interrupted: "Interrupted message to",
};

function handoffLabel(phase: ToolPhase, status: ChatToolCall["status"]): string {
  if (phase === "pending" || phase === "running") return "Messaging";
  if (phase === "done") return "Messaged";
  return ENDED[status] ?? "Failed to message";
}

function ThreadMessage({ name, text }: { name: string; text: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-muted-foreground text-xs">{name}</p>
      <div className="bg-bubble max-w-[92%] self-start rounded-[18px] px-3.5 py-2 text-md leading-6 wrap-break-word whitespace-pre-wrap">
        {text}
      </div>
    </div>
  );
}

export function BotHandoff({ call, botName }: { call: ChatToolCall; botName: string }) {
  const [open, setOpen] = useState(false);
  const to = typeof call.args?.to === "string" ? call.args.to : "";
  const text = typeof call.args?.text === "string" ? call.args.text : "";
  const snippet = oneLine(text).slice(0, 60);
  const { phase } = viewOf(call);
  const failed = phase === "failed" && call.status !== "expired";
  const running = phase === "pending" || phase === "running";

  return (
    <>
      <button
        type="button"
        data-testid="bot-handoff"
        onClick={() => setOpen(true)}
        disabled={!text}
        className={cn(
          "focus-visible:ring-ring flex min-h-6 w-fit max-w-full min-w-0 items-center gap-2 rounded-md text-left text-ui outline-none focus-visible:ring-2 disabled:pointer-events-none",
          failed ? "text-destructive" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <ArrowLeftRight className="size-4 shrink-0" aria-hidden />
        <span className={cn("shrink-0", running && "shimmer-text")}>
          {handoffLabel(phase, call.status)} {to || "bot"}
        </span>
        {snippet && <span className="min-w-0 truncate opacity-70">“{snippet}”</span>}
        {call.durationMs !== undefined && (
          <span className="shrink-0 opacity-70">{formatDuration(call.durationMs)}</span>
        )}
        {text && <ChevronRight className="size-3.5 shrink-0 opacity-60" aria-hidden />}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] gap-0 overflow-hidden p-0 sm:max-w-xl">
          <div className="border-border flex h-12 items-center gap-2 border-b px-4 pr-14">
            <DialogTitle className="text-sm font-medium">{botName}</DialogTitle>
            <ArrowLeftRight className="text-muted-foreground size-3.5" aria-hidden />
            <span className="text-sm font-medium">{to}</span>
          </div>
          <DialogDescription className="sr-only">
            The message {botName} sent to {to}.
          </DialogDescription>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <ThreadMessage name={botName} text={text} />
            {failed && (
              <p className="text-destructive text-xs">
                {call.output || "This message was not delivered."}
              </p>
            )}
          </div>
          <p className="text-muted-foreground border-border border-t px-4 py-2.5 text-center text-xs">
            This chat is view-only
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
