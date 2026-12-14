import { Paperclip, X } from "lucide-react";
import { Button } from "@groot/ui/button";
import type { OutboxEntry } from "../../lib/chat-session";

export function QueuedMessages({
  held,
  onWithdraw,
}: {
  held: OutboxEntry[];
  onWithdraw: (requestId: string) => void;
}) {
  return (
    <ul
      className="mx-auto flex w-full max-w-[calc(46rem+2rem)] flex-col items-end gap-0.5 px-4 pt-2"
      aria-label="Waiting to send"
    >
      {held.map((item) => (
        <QueuedMessageView
          key={`queued-${item.requestId}`}
          item={item}
          onCancel={() => onWithdraw(item.requestId)}
        />
      ))}
    </ul>
  );
}

function QueuedMessageView({ item, onCancel }: { item: OutboxEntry; onCancel: () => void }) {
  const files = item.attachments?.length ?? 0;
  const steering = item.state === "steering";
  return (
    <li
      data-testid="queued-bubble"
      data-mode={steering ? "steer" : "followUp"}
      className="text-muted-foreground flex h-6 max-w-[80%] min-w-0 items-center gap-2 text-[13px]"
    >
      <span className="text-muted-foreground/70 shrink-0 text-xs">
        {steering ? "Steering" : "Queued"}
      </span>
      <span className="min-w-0 flex-1 truncate" title={item.text}>
        {item.text}
      </span>
      {files > 0 && (
        <span className="text-muted-foreground flex shrink-0 items-center gap-0.5 text-xs">
          <Paperclip className="size-3" />
          {files}
        </span>
      )}
      <Button
        size="icon-xs"
        variant="ghost"
        onClick={onCancel}
        aria-label="Cancel this message"
        title={steering ? "Joins the running reply · cancel" : "Sent after this reply · cancel"}
      >
        <X />
      </Button>
    </li>
  );
}
