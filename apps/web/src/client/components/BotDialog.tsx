import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogBody,
} from "@groot/ui/dialog";
import type { Bot } from "../../shared/api/bots";
import type { CatalogModel } from "../../shared/api/models";
import { toast } from "sonner";
import { ApiError } from "@groot/shell/lib/api";
import { botsApi } from "../lib/bots-api";
import { useBotsStore } from "../store/bots";
import { useUiStore } from "../store/ui";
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
import { sectionLabelClass } from "./library";
import { useBotDialogLists } from "./bot-dialog/use-bot-dialog-lists";
import { DefaultBotRow } from "./bot-dialog/DefaultBotRow";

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
    <section aria-label={title} className="border-t border-border pt-4">
      <h3 className={sectionLabelClass}>{title}</h3>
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
    if (bot) {
      void saveEdit(bot);
      return;
    }
    setSaving(true);
    try {
      const payload = draftPayload(draft);
      onSaved(await botsApi.create({ body: payload }));
      onOpenChange(false);
    } catch (error) {
      const message = errorMessage(error, "Failed to save bot");
      if (error instanceof ApiError && error.status === 409) setNameError(message);
      else toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (editing: Bot) => {
    const payload = draftPayload(draft);
    const key = payload.name.toLowerCase();
    const taken = useBotsStore
      .getState()
      .bots.find((other) => other.id !== editing.id && other.name.trim().toLowerCase() === key);
    if (taken) {
      setNameError(`A bot named "${taken.name}" already exists`);
      return;
    }
    const rollBack = useBotsStore.getState().previewName(editing.id, payload.name);
    onOpenChange(false);
    try {
      onSaved(await botsApi.update({ params: { id: editing.id }, body: payload }));
      toast.success("Bot updated");
    } catch (error) {
      rollBack();
      toast.error(errorMessage(error, "Failed to save bot"), {
        action: {
          label: "Edit",
          onClick: () => void useUiStore.getState().openEditBot(editing.id),
        },
      });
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
          <DialogDescription className="sr-only">
            Say what the bot is for, what it can reach, and how far it may go on its own.
          </DialogDescription>
        </DialogHeader>
        <DialogBody
          className="space-y-5"
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            const oneLine = event.target instanceof HTMLInputElement && !event.shiftKey;
            if (!oneLine && !(event.metaKey || event.ctrlKey)) return;
            if (saving || !canSaveDraft(draft)) return;
            event.preventDefault();
            void save();
          }}
        >
          <ProfileSection
            bot={bot}
            draft={draft}
            edit={edit}
            nameError={nameError}
            onNameEdited={() => setNameError(null)}
          />
          <div className="border-t border-border pt-2">
            <AutonomySection
              autonomy={draft.autonomy}
              onChange={(next) => edit("autonomy", next)}
            />
          </div>
          <Part title="What it can reach">
            <ConnectionsSection
              connections={connections}
              draft={draft}
              setDraft={setDraft}
              onLeave={() => onOpenChange(false)}
            />
            <SkillsSection
              skills={skills}
              draft={draft}
              setDraft={setDraft}
              onLeave={() => onOpenChange(false)}
            />
          </Part>
          <Part title="Sharing">
            <SharingSection
              guests={guests}
              draft={draft}
              setDraft={setDraft}
              onLeave={() => onOpenChange(false)}
            />
          </Part>
          {bot && (
            <Part title="Hand-overs">
              <DefaultBotRow bot={bot} />
            </Part>
          )}
        </DialogBody>

        <BotDialogFooter
          bot={bot}
          confirmingDelete={confirmingDelete}
          deleting={deleting}
          saving={saving}
          canSave={canSaveDraft(draft)}
          noModel={!draft.modelId}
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
