import { createContext, useContext, useState, type ReactNode } from "react";
import dayjs from "dayjs";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import type { ChatMessage } from "../../lib/chat-types";
import { useOwnerWebPlugins } from "../../lib/use-owner-web-plugins";
import { MessageActions } from "../../lib/web-slots";
import { webGifts } from "../../plugins";

export function messageTime(at: number, now = Date.now()): { short: string; full: string } {
  const d = dayjs(at);
  const date = d.toDate();
  const time = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const full = date.toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
  const current = dayjs(now);
  if (d.isSame(current, "day")) return { short: time, full };
  if (current.diff(d, "day") < 6) {
    return { short: `${date.toLocaleDateString(undefined, { weekday: "short" })} ${time}`, full };
  }
  const day = date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return { short: `${day}, ${time}`, full };
}

export function CopyButton({ text, at }: { text: string; at?: number }) {
  const stamp = at ? messageTime(at) : undefined;
  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5">
      <CopyAction text={text} />
      {stamp && (
        <time
          dateTime={new Date(at!).toISOString()}
          title={stamp.full}
          className="text-muted-foreground/70 text-2xs leading-none whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100"
        >
          {stamp.short}
        </time>
      )}
    </div>
  );
}

export const TouchMetaContext = createContext(true);

export function MessageMeta({
  text,
  at,
  align = "start",
  actions,
}: {
  text: string;
  at?: number;
  align?: "start" | "end";
  actions?: ReactNode;
}) {
  const stamp = at ? messageTime(at) : undefined;
  const onTouch = useContext(TouchMetaContext);
  return (
    <div
      data-slot="message-meta"
      className={cn(
        "flex h-6 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100",
        !onTouch && "pointer-coarse:hidden",
        align === "end" && "flex-row-reverse",
      )}
    >
      <CopyAction text={text} />
      <PluginActions text={text} />
      {actions}
      {stamp && (
        <time
          dateTime={new Date(at!).toISOString()}
          title={stamp.full}
          className="text-muted-foreground/70 px-1 text-2xs tabular-nums whitespace-nowrap"
        >
          {stamp.short}
        </time>
      )}
    </div>
  );
}

export function MessageEnter({
  fresh,
  align,
  className,
  children,
}: {
  fresh: boolean;
  align: "start" | "end";
  className?: string;
  children: ReactNode;
}) {
  const [animate] = useState(fresh);
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <motion.div
      className={className}
      initial={animate && !reduceMotion ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", duration: 0.16, bounce: 0 }}
      style={{ transformOrigin: align === "end" ? "bottom right" : "bottom left" }}
    >
      {children}
    </motion.div>
  );
}

export function isFresh(message: ChatMessage): boolean {
  if (message.status === "streaming") return true;
  return Boolean(message.createdAt) && Date.now() - message.createdAt < 5_000;
}

function PluginActions({ text }: { text: string }) {
  useOwnerWebPlugins();
  return webGifts(MessageActions).map((action) => (
    <Button
      key={action.label}
      variant="ghost"
      size="icon-xs"
      className="shrink-0"
      aria-label={action.label}
      title={action.label}
      onClick={() => action.run({ text })}
    >
      <action.icon className="size-3.5" />
    </Button>
  ));
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="text-muted-foreground hover:bg-muted hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
      aria-label="Copy message"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        } catch {
          toast.error("Copy failed");
        }
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  );
}
