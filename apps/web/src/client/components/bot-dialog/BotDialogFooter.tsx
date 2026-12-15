import { Button } from "@groot/ui/button";
import { DialogFooter } from "@groot/ui/dialog";
import { Link } from "react-router-dom";
import type { Bot } from "../../../shared/api/bots";

export function BotDialogFooter({
  bot,
  confirmingDelete,
  deleting,
  saving,
  canSave,
  noModel,
  onAskDelete,
  onCancelDelete,
  onDelete,
  onCancel,
  onSave,
}: {
  bot: Bot | null | undefined;
  confirmingDelete: boolean;
  deleting: boolean;
  saving: boolean;
  canSave: boolean;
  noModel: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  return confirmingDelete && bot ? (
    <DialogFooter className="items-center sm:justify-between">
      <p className="text-destructive text-sm">Delete {bot.name}? This cannot be undone.</p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button variant="outline" onClick={onCancelDelete} disabled={deleting}>
          Cancel
        </Button>
        <Button variant="destructive" onClick={onDelete} disabled={deleting}>
          {deleting ? "Deleting…" : "Delete bot"}
        </Button>
      </div>
    </DialogFooter>
  ) : (
    <DialogFooter className={bot || noModel ? "sm:items-center sm:justify-between" : undefined}>
      {noModel && !bot && (
        <p role="status" className="text-muted-foreground text-sm">
          No model yet.{" "}
          <Link
            to="/settings/models"
            onClick={onCancel}
            className="text-foreground underline underline-offset-4"
          >
            Add a model
          </Link>
        </p>
      )}
      {bot && (
        <Button
          variant="ghost"
          className="text-destructive hover:text-destructive sm:-ml-2"
          onClick={onAskDelete}
          disabled={saving}
        >
          Delete bot
        </Button>
      )}
      <div className="flex gap-2">
        <Button variant="outline" className="max-sm:flex-1" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button className="max-sm:flex-1" onClick={onSave} disabled={saving || !canSave}>
          {saving ? "Saving…" : bot ? "Save changes" : "Create bot"}
        </Button>
      </div>
    </DialogFooter>
  );
}
