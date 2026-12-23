import { useState, type FormEvent } from "react";
import { AppWindow, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { asksOwner, type CodeHandoff, type HandoffPullRequest } from "../contract";
import { handoffStatusLabels } from "../../../shared/machines/handoff";
import { errorMessage } from "../../../client/lib/errors";
import { handoffLink, isWebHref } from "../../../shared/handoff-link";
import { isOpenHandoff, useHandoffActions, useT3CodeStatus } from "./queries";
import { MachineStatusBadge } from "../../../client/components/MachineStatusBadge";

const PULL_STATE: Record<HandoffPullRequest["state"], string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
  unchecked: "Not checked",
};

const PULL_CI: Record<NonNullable<HandoffPullRequest["ci"]>, string> = {
  green: "CI green",
  red: "CI red",
  pending: "CI pending",
  none: "No CI",
};

function pullFacts(pull: HandoffPullRequest): string {
  const facts = [PULL_STATE[pull.state]];
  if (pull.ci) facts.push(PULL_CI[pull.ci]);
  if (pull.autoMerge && pull.state !== "merged") facts.push("Auto-merge on");
  return facts.join(" · ");
}

function githubNote(handoff: CodeHandoff): string | null {
  if (handoff.github?.state === "unchecked") return `CI not checked: ${handoff.github.reason}`;
  if (handoff.github?.state === "checking") return "Waiting for CI on GitHub…";
  return null;
}

const SAYS: Record<CodeHandoff["worker"], string> = {
  t3: "T3 Code says",
  sandbox: "The sandbox run says",
};

const CHECKS: Record<CodeHandoff["worker"], string> = {
  t3: "Checks T3 Code reports",
  sandbox: "Checks tiny-agents ran",
};

function ranIn(handoff: Pick<CodeHandoff, "worker" | "workerNote">): string {
  if (handoff.worker === "t3") return "Ran in T3 Code";
  return handoff.workerNote ? `Ran in the sandbox: ${handoff.workerNote}` : "Ran in the sandbox";
}

function workerWords(handoff: CodeHandoff): string | null {
  if (handoff.status !== "done" && handoff.status !== "failed") return null;
  return handoff.summary ? `${SAYS[handoff.worker]}: ${handoff.summary}` : null;
}

const LINK =
  "hover:text-foreground inline-flex min-w-0 items-center gap-1 underline-offset-2 hover:underline";

export function OutLink({ href, children }: { href: string; children: string }) {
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
  const github = githubNote(handoff);
  const words = workerWords(handoff);
  const hasT3Thread = handoff.threads.some((thread) => thread.link.includes("t3-thread://"));
  const baseUrl = useT3CodeStatus(hasT3Thread).latest?.baseUrl ?? null;
  return (
    <div
      className={cn("flex min-w-0 flex-col", compact ? "gap-2" : "gap-1.5")}
      data-handoff={handoff.id}
    >
      <HandoffHeading title={handoff.title} repo={handoff.repo} by={by} status={handoff.status} />
      <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">{ranIn(handoff)}</p>
      {note && (
        <p
          className={cn(
            "whitespace-pre-wrap [overflow-wrap:anywhere]",
            compact
              ? "rounded-lg border border-border/70 bg-background px-2.5 py-2 text-ui leading-snug text-foreground"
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
              <span className={cn("shrink-0", pull.ci === "red" && "text-destructive")}>
                {pullFacts(pull)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {github && <p className="text-muted-foreground text-xs">{github}</p>}
      {words && (
        <p className="text-muted-foreground line-clamp-3 text-xs [overflow-wrap:anywhere]">
          {words}
        </p>
      )}
      {handoff.checks.length > 0 && (
        <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {`${CHECKS[handoff.worker]}: ${handoff.checks
            .map((check) => `${check.command} ${check.passed ? "passed" : "failed"}`)
            .join(", ")}`}
        </p>
      )}
      {actions && isOpenHandoff(handoff) && <HandoffActions handoff={handoff} compact={compact} />}
    </div>
  );
}

function HandoffActions({ handoff, compact }: { handoff: CodeHandoff; compact: boolean }) {
  const { reply, stop, dismiss } = useHandoffActions();
  const [text, setText] = useState("");
  const busy = reply.isPending || stop.isPending || dismiss.isPending;
  const asks = handoff.status === "needs_user";

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body) return;
    try {
      await reply.mutateAsync({ id: handoff.id, text: body });
      setText("");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to send your reply"));
    }
  };
  const putAway = async () => {
    try {
      await dismiss.mutateAsync(handoff.id);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to dismiss the hand-off"));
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
            placeholder={
              handoff.worker === "t3" ? "Reply to T3 Code…" : "Reply to the sandbox run…"
            }
            autoComplete="off"
            variant={compact ? "compact" : "default"}
            className="min-w-36 flex-1"
            value={text}
            disabled={busy}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>
            {reply.isPending ? "Sending…" : "Reply"}
          </Button>
        </>
      )}
      {asksOwner(handoff) && (
        <Button
          type="button"
          size="sm"
          variant="quiet"
          disabled={busy}
          aria-label={`Dismiss ${handoff.title}`}
          onClick={() => void putAway()}
        >
          {dismiss.isPending ? "Dismissing…" : "Dismiss"}
        </Button>
      )}
      <Button
        type="button"
        size="sm"
        variant="quiet"
        disabled={busy}
        aria-label={`Stop ${handoff.title}`}
        onClick={() => void end()}
      >
        {stop.isPending ? "Stopping…" : "Stop"}
      </Button>
    </form>
  );
}
