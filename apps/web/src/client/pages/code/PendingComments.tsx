import { useState } from "react";
import { ChevronRight, X } from "lucide-react";
import { toast } from "sonner";
import { Button, monoClass } from "@groot/ui";
import { cn } from "@groot/ui/lib/utils";
import { errorMessage } from "../../lib/errors";
import { useCommentStore, useThreadComments } from "../../lib/code/comments";
import { projectsApi } from "../../lib/code/projects";

export function PendingComments({
  threadId,
  enabled = true,
  onShow,
  sendNow: canSendNow = true,
}: {
  threadId: string;
  enabled?: boolean;
  onShow?(): void;
  sendNow?: boolean;
}) {
  const comments = useThreadComments(threadId, enabled);
  const remove = useCommentStore((s) => s.remove);
  const sent = useCommentStore((s) => s.sent);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  if (comments.length === 0) return null;

  const sendNow = async () => {
    setSending(true);
    try {
      const result = await projectsApi.sendDrafts({ params: { id: threadId } });
      sent(threadId);
      toast.success(
        `Sent ${result.sent} ${result.sent === 1 ? "comment" : "comments"} to the agent.`,
      );
    } catch (error) {
      toast.error(errorMessage(error, "Could not send the comments."));
    } finally {
      setSending(false);
    }
  };

  const count = comments.length;
  return (
    <section
      aria-label="Comments for the agent"
      className="px-1 text-xs"
      data-testid="code-pending-comments"
    >
      <div className="flex min-h-6 items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Hide comments" : "Show comments"}
          onClick={() => setOpen((o) => !o)}
          className="text-muted-foreground hover:text-foreground flex min-w-0 items-center gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span className="min-w-0 truncate">
            {count} {count === 1 ? "comment goes" : "comments go"} with your next message
          </span>
          <ChevronRight
            className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
            aria-hidden
          />
        </button>
        <span className="flex-1" />
        {canSendNow && (
          <Button size="xs" variant="ghost" onClick={() => void sendNow()} disabled={sending}>
            Send now
          </Button>
        )}
      </div>
      {open && (
        <ul className="divide-border max-h-48 divide-y overflow-y-auto">
          {comments.map((c) => (
            <li key={c.id} className="flex items-start gap-2 py-1.5">
              <button
                type="button"
                onClick={onShow}
                disabled={!onShow}
                title={onShow ? "Show in Changes" : undefined}
                className={cn("text-muted-foreground shrink-0 enabled:hover:underline", monoClass)}
              >
                {c.path}:{c.startLine === c.endLine ? c.startLine : `${c.startLine}-${c.endLine}`}
              </button>
              <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {c.body}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Remove comment"
                className="text-muted-foreground -my-0.5"
                onClick={() =>
                  void remove(threadId, c.id).catch((error: unknown) =>
                    toast.error(errorMessage(error, "Could not remove it.")),
                  )
                }
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
