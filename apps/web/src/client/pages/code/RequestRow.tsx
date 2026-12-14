import { useState } from "react";
import { toast } from "sonner";
import { Button, monoClass } from "@groot/ui";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import type { RequestAnswer, TranscriptItem } from "../../lib/code/api";
import type { TranscriptActions } from "./transcript-context";

export function RequestRow({
  item,
  actions,
}: {
  item: Extract<TranscriptItem, { kind: "request" }>;
  actions: TranscriptActions;
}) {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const open = item.status === "open";
  const answer = (value: RequestAnswer) => {
    setBusy(true);
    actions
      .respond(item.id, value)
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : "Could not answer."),
      )
      .finally(() => setBusy(false));
  };
  const { request } = item;
  const outcome =
    item.status === "allowed"
      ? "Allowed"
      : item.status === "denied"
        ? "Denied"
        : item.status === "answered"
          ? "Answered"
          : item.status === "expired"
            ? "No longer waiting"
            : undefined;
  if (!open) {
    const asked =
      request.kind === "tool"
        ? `Asked to use ${request.name}`
        : (request.questions[0]?.question ?? "Asked a question");
    return (
      <p className="text-muted-foreground flex min-w-0 gap-2 text-sm" data-testid="code-request">
        <span className="min-w-0 truncate">{asked}</span>
        {outcome && <span className="text-muted-foreground/70 shrink-0">{outcome}</span>}
      </p>
    );
  }
  return (
    <Card className="border-border gap-3 rounded-2xl border px-4 ring-0" data-testid="code-request">
      {request.kind === "tool" ? (
        <div className="space-y-1">
          <p className="font-medium">
            Allow <span className={monoClass}>{request.name}</span>?
          </p>
          {request.summary && (
            <p
              className={cn(
                "bg-muted/50 rounded-lg px-3 py-2 text-xs [overflow-wrap:anywhere]",
                monoClass,
              )}
            >
              {request.summary}
            </p>
          )}
          {request.reason && <p className="text-muted-foreground text-xs">{request.reason}</p>}
        </div>
      ) : (
        request.questions.map((q) => (
          <div key={q.question} className="space-y-2">
            <p className="font-medium">{q.question}</p>
            <div className="flex flex-wrap gap-1.5">
              {q.options.map((option) => (
                <Button
                  key={option.label}
                  size="sm"
                  variant={picked[q.question] === option.label ? "default" : "outline"}
                  disabled={busy}
                  title={option.description}
                  aria-pressed={picked[q.question] === option.label}
                  onClick={() => setPicked((p) => ({ ...p, [q.question]: option.label }))}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </div>
        ))
      )}
      <div className="flex gap-2">
        {request.kind === "tool" ? (
          <>
            <Button size="sm" disabled={busy} onClick={() => answer({ decision: "allow" })}>
              Allow
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => answer({ decision: "deny" })}
            >
              Deny
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            disabled={busy || request.questions.some((q) => picked[q.question] === undefined)}
            onClick={() => answer({ answers: picked })}
          >
            Answer
          </Button>
        )}
      </div>
    </Card>
  );
}
