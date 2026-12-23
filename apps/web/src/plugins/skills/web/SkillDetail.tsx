import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { ErrorState } from "@groot/ui/empty-state";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { useConfirm } from "@groot/ui/primitives";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { Section } from "@groot/shell/components/layout/Section";
import { useBotChoices } from "../../../client/queries/bot-choices";
import { useSetSkill, useSkill, useSkillMutations } from "./queries";
import { SkillFileList } from "./SkillFileList";
import { SkillHistory } from "./detail/SkillHistory";
import { SkillInstructions } from "./detail/SkillInstructions";
import { LeaveGuard } from "../../../client/components/LeaveGuard";
import { BotsUsingSection } from "../../../client/components/BotsUsingSection";
import { errorMessage } from "../../../client/lib/errors";
import { isModEnter, isModSave } from "../../../client/lib/form-keys";
import type { Skill } from "../contract";

export function SkillDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const resource = useSkill(id);
  const skill = resource.latest ?? null;
  const setSkill = useSetSkill(id);
  const mutations = useSkillMutations();
  const bots = useBotChoices().data ?? null;
  const [form, setForm] = useState({ description: "", body: "" });
  const [formFor, setFormFor] = useState<string | null>(null);
  if (skill && formFor !== id) {
    setFormFor(id);
    setForm({ description: skill.description, body: skill.body });
  }
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const confirm = useConfirm();

  if (resource.status === "failed") {
    return (
      <PageLayout title="Skill" backTo="/skills">
        <ErrorState
          title="Couldn't load skill"
          description={resource.loadError}
          action={
            <Button variant="outline" size="sm" onClick={() => void resource.refresh()}>
              Retry
            </Button>
          }
        />
      </PageLayout>
    );
  }

  if (!skill) {
    return (
      <PageLayout title="Skill" backTo="/skills">
        <SkeletonList />
      </PageLayout>
    );
  }

  const dirty = form.description !== skill.description || form.body !== skill.body;

  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const updated = await mutations.update.mutateAsync({
        id,
        input: { description: form.description.trim(), body: form.body, revision: skill.revision },
      });
      setSkill(updated);
      setForm({ description: updated.description, body: updated.body });
      toast.success("Skill saved");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save skill"));
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save();
  };

  const saveKeys = (event: KeyboardEvent) => {
    if (!isModEnter(event) && !isModSave(event)) return;
    event.preventDefault();
    void save();
  };

  const restored = (updated: Skill) => {
    setSkill(updated);
    setForm({ description: updated.description, body: updated.body });
  };

  const toggleBot = async (botId: string) => {
    const previous = skill.botIds;
    const botIds = previous.includes(botId)
      ? previous.filter((b) => b !== botId)
      : [...previous, botId];
    setSkill({ ...skill, botIds });
    try {
      setSkill(await mutations.update.mutateAsync({ id, input: { botIds } }));
    } catch (error) {
      setSkill((current) => ({ ...current, botIds: previous }));
      toast.error(errorMessage(error, "Failed to update bots"));
    }
  };

  const setAllBots = async (allBots: boolean) => {
    const previous = skill;
    setSkill({ ...skill, allBots });
    try {
      setSkill(await mutations.update.mutateAsync({ id, input: { allBots } }));
    } catch (error) {
      setSkill(previous);
      toast.error(errorMessage(error, "Failed to update bots"));
    }
  };

  const usedBy = skill.botIds.length;

  const remove = async () => {
    const confirmed = await confirm({
      title: "Delete skill?",
      description:
        usedBy > 0
          ? `${usedBy} ${usedBy === 1 ? "bot uses" : "bots use"} "${skill.name}" and will lose access. This can't be undone.`
          : `"${skill.name}" will be permanently deleted.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;
    setDeleting(true);
    try {
      await mutations.remove.mutateAsync(id);
      toast.success("Skill deleted");
      navigate("/skills");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete skill"));
      setDeleting(false);
    }
  };

  return (
    <PageLayout
      title={skill.name}
      backTo="/skills"
      actions={
        <Button size="sm" onClick={() => void save()} disabled={!dirty || saving}>
          Save changes
        </Button>
      }
    >
      <LeaveGuard when={dirty && !deleting} />

      <form noValidate className="space-y-8" onSubmit={submit}>
        <div className="space-y-1.5">
          <Label htmlFor="skill-description">Description</Label>
          <Input
            id="skill-description"
            value={form.description}
            maxLength={1024}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            onKeyDown={saveKeys}
          />
          <p className="text-xs text-muted-foreground">
            A bot reads this to decide whether to load the skill.
          </p>
        </div>

        <SkillInstructions form={form} setForm={setForm} onKeyDown={saveKeys} />
      </form>

      <BotsUsingSection
        idPrefix={`skill-bot-${skill.id}`}
        bots={bots}
        botIds={skill.botIds}
        allBots={skill.allBots}
        onToggleBot={(botId) => void toggleBot(botId)}
        onSetAllBots={(on) => void setAllBots(on)}
        checkboxLabel={(bot) => `Use ${skill.name} with ${bot.name}`}
        emptyDescription="Create a bot to assign this skill to it."
      />

      <Section title="Files" meta={`${skill.files.length} bundled`}>
        <SkillFileList files={skill.files} />
      </Section>

      <SkillHistory skill={skill} onRestored={restored} />

      <div className="border-t border-border pt-4">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.5 text-destructive hover:text-destructive"
          disabled={deleting}
          onClick={() => void remove()}
        >
          Delete skill
        </Button>
      </div>
    </PageLayout>
  );
}
