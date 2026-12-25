import { useState } from "react";
import { toast } from "sonner";
import { Webhook } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { TaskHookState } from "../contract";
import { errorMessage } from "../../../client/lib/errors";
import { tasksApi } from "./tasks-api";
import { CopyButton } from "../../../client/components/CopyButton";
import { Spinner } from "../../../client/components/ui/spinner";

function hookLine(state: TaskHookState): string {
  if (!state.exists) return "This watch has no webhook URL yet.";
  return state.madeAt
    ? `This watch has a webhook URL, made ${formatRelativeTime(state.madeAt)}.`
    : "This watch has a webhook URL.";
}

export function WatchHook({ taskId }: { taskId: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<TaskHookState | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const show = async () => {
    setOpen(true);
    setUrl(null);
    setState(null);
    try {
      setState(await tasksApi.hookState({ params: { id: taskId } }));
    } catch (error) {
      toast.error(errorMessage(error, "Could not read the webhook URL"));
      setOpen(false);
    }
  };

  const make = async () => {
    setBusy(true);
    try {
      const made = await tasksApi.hook({ params: { id: taskId } });
      setUrl(made.url);
      setState({ exists: true, madeAt: made.madeAt });
    } catch (error) {
      toast.error(errorMessage(error, "Could not make a webhook URL"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Webhook URL"
        title="Webhook URL"
        onClick={() => void show()}
      >
        <Webhook />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Webhook URL</DialogTitle>
            <DialogDescription>
              Anything that POSTs to this URL makes the bot look again at once, at most once a
              minute.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            {state === null ? (
              <div className="flex justify-center py-2">
                <Spinner />
              </div>
            ) : url ? (
              <>
                <p className="text-sm">Copy it now: it is shown only once.</p>
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={url}
                    aria-label="Webhook URL"
                    onFocus={(e) => e.target.select()}
                  />
                  <CopyButton text={url} label="Copy webhook URL" />
                </div>
              </>
            ) : (
              <>
                <p className="text-sm">{hookLine(state)}</p>
                {state.exists && (
                  <p className="text-muted-foreground text-xs">
                    It is shown only when it is made. Making a new URL stops the old one.
                  </p>
                )}
              </>
            )}
          </DialogBody>
          {state !== null && !url && (
            <DialogFooter>
              <Button onClick={() => void make()} disabled={busy}>
                {state.exists ? "Make a new URL" : "Make a URL"}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
