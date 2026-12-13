import { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { Input } from "@groot/ui/input";
import { Switch } from "@groot/ui/switch";
import { monoClass } from "@groot/ui/typography";
import { cn } from "@groot/ui/lib/utils";
import type { Routine, RoutineHook } from "../../../../shared/api/routines";

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : `Couldn't copy the ${what}`);
  }
}

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <Input
        readOnly
        aria-label={label}
        value={value}
        className={cn(monoClass, "w-full")}
        onFocus={(event) => event.currentTarget.select()}
      />
      <Button
        variant="outline"
        size="icon"
        aria-label={`Copy ${label}`}
        onClick={() => void copy(value, label)}
      >
        <Copy className="size-4" />
      </Button>
    </div>
  );
}

export function HookUrlDialog({
  routine,
  busy,
  onMake,
  onOpenChange,
}: {
  routine: Routine | null;
  busy: boolean;
  onMake: (signed: boolean) => Promise<RoutineHook | undefined>;
  onOpenChange: (open: boolean) => void;
}) {
  const [signed, setSigned] = useState(true);
  const [made, setMade] = useState<RoutineHook | null>(null);
  const make = async () => {
    const hook = await onMake(signed);
    if (hook) setMade(hook);
  };

  return (
    <Dialog open={routine !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Webhook URL for {routine?.name}</DialogTitle>
          <DialogDescription>
            {made
              ? "Copy it now: it is shown only once, and making a new one stops this one."
              : "A POST to this URL runs the routine with the request body as its input."}
          </DialogDescription>
        </DialogHeader>
        {made ? (
          <DialogBody className="space-y-3">
            <CopyField label="Webhook URL" value={made.url} />
            {made.secret && (
              <>
                <CopyField label="Signing secret" value={made.secret} />
                <p className="text-xs text-muted-foreground">
                  Sign each delivery with this secret, Standard Webhooks style (webhook-id,
                  webhook-timestamp and webhook-signature headers). Unsigned deliveries, and ones
                  more than 5 minutes old, are refused.
                </p>
              </>
            )}
            <p className="text-xs text-muted-foreground">
              {made.secret
                ? "A repeated webhook-id runs once."
                : "Send an Idempotency-Key header so a retried delivery runs once."}{" "}
              Deliveries that arrive during a run wait and go into the next run together.
            </p>
          </DialogBody>
        ) : (
          <DialogBody className="space-y-3">
            <div className="flex items-start justify-between gap-4 text-sm">
              <span>
                <span className="font-medium">Sign deliveries (Standard Webhooks)</span>
                <span className="block text-xs text-muted-foreground">
                  The sender must sign each request with a secret shown next to the URL. Turn off
                  for senders that can't sign.
                </span>
              </span>
              <Switch checked={signed} onCheckedChange={setSigned} aria-label="Sign deliveries" />
            </div>
            {routine?.hasHook && (
              <p className="text-xs text-muted-foreground">
                A new URL stops the old one from working.
              </p>
            )}
          </DialogBody>
        )}
        {!made && (
          <DialogFooter>
            <Button onClick={() => void make()} disabled={busy}>
              {routine?.hasHook ? "Make new URL" : "Make URL"}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
