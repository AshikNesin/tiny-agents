import { useState } from "react";
import { toast } from "sonner";
import { Webhook } from "lucide-react";
import { Button, Input } from "@groot/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { errorMessage } from "../../lib/errors";
import { tasksApi } from "../../lib/tasks-api";
import { CopyButton } from "../../components/CopyButton";

export function WatchHook({ taskId }: { taskId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    try {
      setUrl((await tasksApi.hook({ params: { id: taskId } })).url);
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
        size="sm"
        disabled={busy}
        aria-label="Make a webhook URL"
        title="Make a webhook URL"
        onClick={() => void make()}
      >
        <Webhook className="size-4" />
      </Button>
      <Dialog open={url !== null} onOpenChange={(open) => !open && setUrl(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Webhook URL</DialogTitle>
            <DialogDescription>
              Copy it now: it is shown only once. Anything that POSTs to this URL makes the bot look
              again at once, at most once a minute. Making a new URL stops the old one.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input
              readOnly
              value={url ?? ""}
              aria-label="Webhook URL"
              onFocus={(e) => e.target.select()}
            />
            <CopyButton text={url ?? ""} label="Copy webhook URL" />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
