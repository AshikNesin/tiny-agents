import { useState, type FormEvent } from "react";
import { AppWindow, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import type { CodeHandoff, HandoffPullState } from "../../shared/api/t3code";
import { handoffStatusLabels } from "../../shared/machines/handoff";
import { errorMessage } from "../lib/errors";
import { handoffLink, isWebHref } from "../lib/handoff-link";
import { isOpenHandoff, useHandoffActions, useT3CodeStatus } from "../queries/t3code";
import { MachineStatusBadge } from "./MachineStatusBadge";

const PULL_STATE: Record<HandoffPullState, string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

const LINK =
  "hover:text-foreground inline-flex min-w-0 items-center gap-1 underline-offset-2 hover:underline";

function OutLink({ href, children }: { href: string; children: string }) {
  const external = isWebHref(href);
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      className={LINK}
    >
      <span className="truncate">{children}</span>
      <ExternalLink className="size-3 shrink-0" aria-hidden />
    </a>
  );
}

export function HandoffHeading({
  title,
  repo,
  by,
  status,
}: {
  title: string;
  repo: string | null;
  by?: string;
  status?: CodeHandoff["status"];
}) {
  const where = [by, repo].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0">
      <p className="flex min-w-0 items-center gap-2 text-sm">
        <span className="truncate font-medium">{title}</span>
        {status && <MachineStatusBadge status={status} labels={handoffStatusLabels} />}
      </p>
      {where && (
        <p className={cn("text-muted-foreground truncate text-xs", !by && monoClass)}>{where}</p>
      )}
    </div>
  );
}

function handoffNote(handoff: CodeHandoff): string | null {
  if (handoff.status === "needs_user") return handoff.question;
  if (handoff.status === "unsent") return handoff.summary;
  return null;
}

export function HandoffSummary({
  handoff,
  by,
  actions = false,
  compact = false,
}: {
  handoff: CodeHandoff;
  by?: string;
  actions?: boolean;
  compact?: boolean;
}) {
  const note = handoffNote(handoff);
  const hasT3Thread = handoff.threads.some((thread) => thread.link.includes("t3-thread://"));
  const baseUrl = useT3CodeStatus(hasT3Thread).latest?.baseUrl ?? null;
  return (
    <div
      className={cn("flex min-w-0 flex-col", compact ? "gap-2" : "gap-1.5")}
      data-handoff={handoff.id}
    >
      <HandoffHeading title={handoff.title} repo={handoff.repo} by={by} status={handoff.status} />
      {note && (
        <p
          className={cn(
            "whitespace-pre-wrap [overflow-wrap:anywhere]",
            compact
              ? "rounded-lg border border-border/70 bg-background px-2.5 py-2 text-[13px] leading-snug text-foreground"
              : "text-sm",
          )}
        >
          {note}
        </p>
      )}
      {(handoff.threads.length > 0 || handoff.pullRequests.length > 0) && (
        <ul className="text-muted-foreground flex min-w-0 flex-col gap-0.5 text-xs">
          {handoff.threads.map((thread) => {
            const link = handoffLink(thread.link, baseUrl);
            return (
              <li key={thread.threadId} className="flex min-w-0 items-center gap-1.5">
                {link.href ? (
                  <>
                    <OutLink href={link.href}>{link.text}</OutLink>
                    {link.appHref && link.appHref !== link.href && (
                      <a
                        href={link.appHref}
                        aria-label="Open in T3 Code app"
                        title="Open in T3 Code app"
                        className="text-muted-foreground/70 hover:text-foreground inline-flex shrink-0 items-center"
                      >
                        <AppWindow className="size-3" aria-hidden />
                      </a>
                    )}
                  </>
                ) : (
                  <span className="[overflow-wrap:anywhere] select-text">{link.text}</span>
                )}
              </li>
            );
          })}
          {handoff.pullRequests.map((pull) => (
            <li key={pull.url} className="flex min-w-0 items-center gap-2">
              <OutLink href={pull.url}>{pull.url.replace(/^https?:\/\//, "")}</OutLink>
              <span className="shrink-0">{PULL_STATE[pull.state]}</span>
            </li>
          ))}
        </ul>
      )}
      {actions && isOpenHandoff(handoff) && <HandoffActions handoff={handoff} compact={compact} />}
    </div>
  );
}

function HandoffActions({ handoff, compact }: { handoff: CodeHandoff; compact: boolean }) {
  const { reply, stop } = useHandoffActions();
  const [text, setText] = useState("");
  const busy = reply.isPending || stop.isPending;
  const asks = handoff.status === "needs_user";

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body) return;
    try {
      await reply.mutateAsync({ id: handoff.id, text: body });
      setText("");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to send your reply to T3 Code"));
    }
  };
  const end = async () => {
    try {
      await stop.mutateAsync(handoff.id);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to stop the hand-off"));
    }
  };

  return (
    <form
      onSubmit={(event) => void send(event)}
      aria-label={`Reply to ${handoff.title}`}
      className={cn("flex min-w-0 flex-wrap items-center gap-1.5", compact ? "pt-0.5" : "pt-1")}
    >
      {asks && (
        <>
          <Input
            aria-label="Your reply"
            placeholder="Reply to T3 Code…"
            autoComplete="off"
            className={cn("min-w-36 flex-1", compact && "h-8 bg-background text-xs sm:text-[13px]")}
            value={text}
            disabled={busy}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>
            {reply.isPending ? "Sending…" : "Reply"}
          </Button>
        </>
      )}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-muted-foreground hover:text-foreground"
        disabled={busy}
        aria-label={`Stop ${handoff.title}`}
        onClick={() => void end()}
      >
        {stop.isPending ? "Stopping…" : "Stop"}
      </Button>
    </form>
  );
}
