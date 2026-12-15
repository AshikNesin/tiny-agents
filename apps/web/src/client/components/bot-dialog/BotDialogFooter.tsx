import { Button } from "@groot/ui/button";
import { DialogFooter } from "@groot/ui/dialog";
import { Link } from "react-router-dom";
import type { Bot } from "../../../shared/api/bots";

export function BotDialogFooter({
  bot,
  confirmingDiscard,
  saving,
  canSave,
  noModel,
  onDelete,
  onKeepEditing,
  onDiscard,
  onCancel,
  onSave,
}: {
  bot: Bot | null | undefined;
  confirmingDiscard: boolean;
  saving: boolean;
  canSave: boolean;
  noModel: boolean;
  onDelete: () => void;
  onKeepEditing: () => void;
  onDiscard: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  return confirmingDiscard ? (
    <DialogFooter className="items-center sm:justify-between">
      <p role="status" className="text-sm text-foreground">
        Discard your changes?
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        <Button variant="outline" onClick={onDiscard}>
          Discard
        </Button>
        <Button autoFocus onClick={onKeepEditing}>
          Keep editing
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
          onClick={onDelete}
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
