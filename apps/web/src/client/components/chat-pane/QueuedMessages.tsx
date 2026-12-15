import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Clock, CornerDownRight, Paperclip, Pencil, X } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import type { OutboxEntry } from "../../lib/chat-session";

export function QueuedMessages({
  held,
  waitingOnYou = false,
  onWithdraw,
  onEdit,
}: {
  held: OutboxEntry[];
  waitingOnYou?: boolean;
  onWithdraw: (requestId: string) => void;
  onEdit?: (item: OutboxEntry) => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <div className="px-4 pt-2">
      <ul
        className="mx-auto flex w-full max-w-[46rem] flex-col gap-1.5"
        aria-label="Waiting to send"
      >
        <AnimatePresence initial={false}>
          {held.map((item) => (
            <QueuedMessageView
              key={`queued-${item.requestId}`}
              item={item}
              waitingOnYou={waitingOnYou}
              reduceMotion={reduceMotion}
              onEdit={onEdit ? () => onEdit(item) : undefined}
              onCancel={() => onWithdraw(item.requestId)}
            />
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}

function QueuedMessageView({
  item,
  waitingOnYou,
  reduceMotion,
  onEdit,
  onCancel,
}: {
  item: OutboxEntry;
  waitingOnYou: boolean;
  reduceMotion: boolean;
  onEdit?: () => void;
  onCancel: () => void;
}) {
  const files = item.attachments?.length ?? 0;
  const steering = item.state === "steering" && !waitingOnYou;
  return (
    <motion.li
      layout={!reduceMotion}
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.99 }}
      transition={{ duration: 0.14, ease: "easeOut" }}
      data-testid="queued-bubble"
      data-mode={steering ? "steer" : "followUp"}
      className="bg-composer/90 border-border hover:border-input flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 shadow-2xs"
    >
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-none font-medium",
          steering
            ? "bg-info/10 text-info border-info/20"
            : "bg-secondary text-muted-foreground border-border",
        )}
      >
        {steering ? (
          <CornerDownRight className="size-3" aria-hidden />
        ) : (
          <Clock className="size-3" aria-hidden />
        )}
        {steering ? "Steering" : waitingOnYou ? "After you answer" : "Queued"}
      </span>
      <span className="text-foreground/90 min-w-0 flex-1 truncate text-[13px]" title={item.text}>
        {item.text}
      </span>
      {files > 0 && (
        <span className="text-muted-foreground flex shrink-0 items-center gap-0.5 text-xs">
          <Paperclip className="size-3" aria-hidden />
          {files}
        </span>
      )}
      <div className="flex shrink-0 items-center gap-0.5">
        {onEdit && files === 0 && (
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={onEdit}
            aria-label="Edit queued message"
            title="Edit in composer"
            className="text-muted-foreground hover:text-foreground"
          >
            <Pencil className="size-3" />
          </Button>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={onCancel}
          aria-label="Cancel this message"
          title={
            steering
              ? "Joins the running reply · cancel"
              : waitingOnYou
                ? "Sent once you answer the card above · cancel"
                : "Sent after this reply · cancel"
          }
          className="text-muted-foreground hover:text-destructive"
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </motion.li>
  );
}
