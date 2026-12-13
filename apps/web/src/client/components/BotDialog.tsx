import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogBody,
} from "@groot/ui/dialog";
import { metaLabelClass } from "@groot/ui/typography";
import type { Bot } from "../../shared/api/bots";
import type { CatalogModel } from "../../shared/api/models";
import { toast } from "sonner";
import { ApiError } from "@groot/shell/lib/api";
import { botsApi } from "../lib/bots-api";
import { errorMessage } from "../lib/errors";
import {
  canSaveDraft,
  draftFrom,
  draftModelId,
  draftPayload,
  draftProblem,
  fallbackModelId,
  type BotDraft,
} from "../lib/bot-draft";
import { AutonomySection } from "./bot-dialog/AutonomySection";
import { BotDialogFooter } from "./bot-dialog/BotDialogFooter";
import { ConnectionsSection } from "./bot-dialog/ConnectionsSection";
import { ProfileSection } from "./bot-dialog/ProfileSection";
import { SharingSection } from "./bot-dialog/SharingSection";
import { SkillsSection } from "./bot-dialog/SkillsSection";
import { useBotDialogLists } from "./bot-dialog/use-bot-dialog-lists";

interface BotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  models: CatalogModel[];
  defaultModelId?: string;
  bot?: Bot | null;
  onSaved: (bot: Bot) => void;
  onDeleted?: (bot: Bot) => void;
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <h3 className={metaLabelClass}>{title}</h3>
      {children}
    </section>
  );
}

export function BotDialog({
  open,
  onOpenChange,
  models,
  defaultModelId,
  bot,
  onSaved,
  onDeleted,
}: BotDialogProps) {
  const modelId = draftModelId(bot, models, fallbackModelId(defaultModelId, models));
  const [draft, setDraft] = useState<BotDraft>(() => draftFrom(bot, modelId));
  const edit = <K extends keyof BotDraft>(key: K, value: BotDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft(draftFrom(bot, modelId));
      setNameError(null);
    }
  }
  if (open && !draft.modelId && modelId) setDraft((current) => ({ ...current, modelId }));

  const { connections, skills, guests } = useBotDialogLists(open);

  const save = async () => {
    const problem = draftProblem(draft);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const payload = draftPayload(draft);
      const saved = bot
        ? await botsApi.update({ params: { id: bot.id }, body: payload })
        : await botsApi.create({ body: payload });
      onSaved(saved);
      onOpenChange(false);
      if (bot) toast.success("Bot updated");
    } catch (error) {
      const message = errorMessage(error, "Failed to save bot");
      if (error instanceof ApiError && error.status === 409) setNameError(message);
      else toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!bot) return;
    setDeleting(true);
    try {
      await botsApi.remove({ params: { id: bot.id } });
      setConfirmingDelete(false);
      onOpenChange(false);
      onDeleted?.(bot);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete bot"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setConfirmingDelete(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="h-[min(85dvh,760px)] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{bot ? `Edit ${bot.name}` : "New bot"}</DialogTitle>
          <DialogDescription>
            A bot looks after one area for you. Say what it is for, what it can reach, and how far
            it may go on its own.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-6">
          <div className="space-y-4">
            <ProfileSection
              bot={bot}
              draft={draft}
              edit={edit}
              nameError={nameError}
              onNameEdited={() => setNameError(null)}
              saving={saving}
              onDelete={() => setConfirmingDelete(true)}
            />
          </div>
          <AutonomySection autonomy={draft.autonomy} onChange={(next) => edit("autonomy", next)} />
          <Part title="What it can reach">
            <ConnectionsSection connections={connections} draft={draft} setDraft={setDraft} />
            <SkillsSection skills={skills} draft={draft} setDraft={setDraft} />
          </Part>
          <Part title="Sharing">
            <SharingSection guests={guests} draft={draft} setDraft={setDraft} />
          </Part>
        </DialogBody>

        <BotDialogFooter
          bot={bot}
          confirmingDelete={confirmingDelete}
          deleting={deleting}
          saving={saving}
          canSave={canSaveDraft(draft)}
          onAskDelete={() => setConfirmingDelete(true)}
          onCancelDelete={() => setConfirmingDelete(false)}
          onDelete={remove}
          onCancel={() => onOpenChange(false)}
          onSave={save}
        />
      </DialogContent>
    </Dialog>
  );
}
