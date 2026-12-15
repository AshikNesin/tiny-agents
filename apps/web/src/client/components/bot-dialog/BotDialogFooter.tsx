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
    <DialogFooter
      start={
        <p role="status" className="text-sm text-foreground">
          Discard your changes?
        </p>
      }
    >
      <Button variant="outline" onClick={onDiscard}>
        Discard
      </Button>
      <Button autoFocus onClick={onKeepEditing}>
        Keep editing
      </Button>
    </DialogFooter>
  ) : (
    <DialogFooter
      start={
        bot ? (
          <Button
            variant="ghost"
            className="text-destructive hover:text-destructive sm:-ml-2"
            onClick={onDelete}
            disabled={saving}
          >
            Delete bot
          </Button>
        ) : noModel ? (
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
        ) : null
      }
    >
      <Button variant="outline" onClick={onCancel} disabled={saving}>
        Cancel
      </Button>
      <Button onClick={onSave} disabled={saving || !canSave}>
        {saving ? "Saving…" : bot ? "Save changes" : "Create bot"}
      </Button>
    </DialogFooter>
  );
}
