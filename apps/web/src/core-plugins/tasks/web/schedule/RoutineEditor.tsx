import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogBody,
} from "@groot/ui/dialog";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { Label } from "@groot/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import type { Routine, RoutineAction } from "../../../routines/contract";
import { landingBotId } from "../../../../client/lib/last-bot";
import { useBotChoices } from "../../../../client/queries/bot-choices";
import { useRoutineMutations } from "../../../routines/web/public";
import {
  MAX_NAME_CHARS,
  MAX_PROMPT_CHARS,
  friendlySchedule,
  formatIn,
  previewFireTimes,
  MAX_PROGRESS_CHARS,
} from "../../../../shared/routines-schedule";
import { errorMessage } from "../../../../client/lib/errors";
import { submitOnModEnter } from "../../../../client/lib/form-keys";
import {
  compileSchedule,
  defaultForm,
  formFromRoutine,
  nameFromPrompt,
  zoneOf,
  browserTimeZone,
  type EditorForm,
} from "./routine-form";
import { ScheduleFields } from "./ScheduleFields";

export function RoutineEditor({
  open,
  routine,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  routine: Routine | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}) {
  const choices = useBotChoices({ enabled: open });
  const bots = choices.data ?? null;
  const { create, update } = useRoutineMutations();
  const [form, setForm] = useState<EditorForm>(() => defaultForm());
  const [saving, setSaving] = useState(false);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [botsSeen, setBotsSeen] = useState(bots);
  if (bots !== botsSeen) {
    setBotsSeen(bots);
    if (open && bots) {
      const pick = bots.find((bot) => bot.isDefault)?.id ?? landingBotId(bots);
      if (pick && !form.botId) setForm({ ...form, botId: pick });
    }
  }

  const routineKey = routine?.id ?? null;
  const [wasOpen, setWasOpen] = useState(open);
  const opened = open && !wasOpen;
  if (open !== wasOpen) setWasOpen(open);
  if (opened && routineKey === null) {
    setLoadedId(null);
    setForm(defaultForm());
  } else if (open && routineKey !== loadedId) {
    setLoadedId(routineKey);
    setForm(routine ? formFromRoutine(routine) : defaultForm());
  }

  const timeZone = zoneOf(form, routine?.timeZone ?? browserTimeZone());
  const compiled = compileSchedule(form, timeZone);
  const preview = useMemo(() => {
    if (!compiled.schedule) return null;
    try {
      const count = compiled.schedule.kind === "once" ? 1 : 3;
      return {
        sentence: friendlySchedule(compiled.schedule, timeZone),
        times: previewFireTimes(compiled.schedule, new Date(), timeZone, count).map((time) =>
          formatIn(time, timeZone),
        ),
      };
    } catch {
      return null;
    }
  }, [compiled.schedule, timeZone]);

  const set = <K extends keyof EditorForm>(key: K, value: EditorForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (bots === null || bots.length === 0) {
      toast.error("Create a bot first");
      return;
    }
    if (!form.botId || !form.prompt.trim()) {
      toast.error("Pick a bot and write a prompt");
      return;
    }
    if (!compiled.schedule) {
      toast.error(compiled.error);
      return;
    }
    setSaving(true);
    try {
      const checkUrl = form.checkUrl.trim();
      const base = {
        botId: form.botId,
        name: form.name.trim() || nameFromPrompt(form.prompt),
        prompt: form.prompt.trim(),
        action: form.action,
        schedule: compiled.schedule,
        tz: form.tz.trim() || null,
        check: checkUrl ? { url: checkUrl } : null,
      };
      if (routine) {
        await update.mutateAsync({
          id: routine.id,
          input: { ...base, progress: form.progress.trim() || null },
        });
      } else await create.mutateAsync(base);
      toast.success(routine ? "Schedule saved" : "Schedule created");
      await onSaved();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save the schedule"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{routine ? "Edit schedule" : "New schedule"}</DialogTitle>
        </DialogHeader>
        <form noValidate className="contents" onSubmit={(event) => void save(event)}>
          <DialogBody>
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label>Bot</Label>
                <Select value={form.botId} onValueChange={(v) => set("botId", v)}>
                  <SelectTrigger aria-label="Bot" className="w-full">
                    <SelectValue placeholder={bots === null ? "Loading bots…" : "Pick a bot"} />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-72">
                    {(bots ?? []).map((bot) => (
                      <SelectItem key={bot.id} value={bot.id}>
                        {bot.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Each run</Label>
                <Select
                  value={form.action}
                  onValueChange={(v) => set("action", v as RoutineAction)}
                >
                  <SelectTrigger aria-label="Each run" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="ask">Ask the bot, post its reply</SelectItem>
                    <SelectItem value="say">Post this text as-is (no model)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="routine-prompt">
                  {form.action === "say" ? "Message" : "Prompt"}
                </Label>
                <Textarea
                  id="routine-prompt"
                  autoFocus={!routine}
                  rows={4}
                  className="min-h-24"
                  value={form.prompt}
                  maxLength={MAX_PROMPT_CHARS}
                  onChange={(e) => set("prompt", e.target.value)}
                  onKeyDown={submitOnModEnter}
                  placeholder={
                    form.action === "say"
                      ? "What should the message say?"
                      : "What should the bot do each run? When there's nothing new, it stays quiet."
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="routine-name">
                  Name <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="routine-name"
                  value={form.name}
                  maxLength={MAX_NAME_CHARS}
                  onChange={(e) => set("name", e.target.value)}
                  placeholder={nameFromPrompt(form.prompt) || "e.g. Morning digest"}
                />
              </div>

              <ScheduleFields form={form} set={set} timeZone={timeZone} />

              <div className="grid gap-5 sm:grid-cols-2 sm:gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="routine-tz">Time zone</Label>
                  <Input
                    id="routine-tz"
                    value={form.tz}
                    onChange={(e) => set("tz", e.target.value)}
                    placeholder="Your default"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="routine-check">Only when this changes</Label>
                  <Input
                    id="routine-check"
                    type="url"
                    value={form.checkUrl}
                    onChange={(e) => set("checkUrl", e.target.value)}
                    placeholder="Optional, https://…"
                  />
                </div>
              </div>

              {routine && (
                <div className="space-y-1.5">
                  <Label htmlFor="routine-progress">Progress note</Label>
                  <Textarea
                    id="routine-progress"
                    rows={3}
                    value={form.progress}
                    maxLength={MAX_PROGRESS_CHARS}
                    onChange={(e) => set("progress", e.target.value)}
                    onKeyDown={submitOnModEnter}
                    placeholder="Empty for now."
                  />
                  <p className="text-xs text-muted-foreground">
                    Each run can leave a note for the next one. Clear it to start over.
                  </p>
                </div>
              )}

              <div className="border-border space-y-1.5 border-t pt-4">
                <p className="text-muted-foreground text-xs font-medium">Next runs</p>
                {compiled.schedule && preview ? (
                  <>
                    <p className="text-sm">{preview.sentence}</p>
                    <ul className="space-y-0.5">
                      {preview.times.map((time) => (
                        <li key={time} className="text-xs text-muted-foreground">
                          {time}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{compiled.error}</p>
                )}
                <p className="text-muted-foreground text-xs">
                  The bot posts each run's message in its chat.
                </p>
              </div>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !compiled.schedule || !form.botId || !form.prompt.trim()}
            >
              {routine ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
