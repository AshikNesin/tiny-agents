import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Breadcrumbs } from "@groot/ui/breadcrumb";
import { Button } from "@groot/ui/button";
import { ErrorState } from "@groot/ui/empty-state";
import { useConfirm } from "@groot/ui/primitives";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { Section } from "@groot/shell/components/layout/Section";
import { useBotChoices } from "../../queries/bot-choices";
import { useSetSkill, useSkill, useSkillMutations } from "../../queries/skills";
import { SkillFileList } from "../../components/skills/SkillFileList";
import { SkillDetailsCard } from "./detail/SkillDetailsCard";
import { SkillHistory } from "./detail/SkillHistory";
import { SkillInstructions } from "./detail/SkillInstructions";
import { LeaveGuard } from "../../components/LeaveGuard";
import { BotsUsingSection } from "../../components/BotsUsingSection";
import { errorMessage } from "../../lib/errors";
import type { Skill } from "../../../shared/api/skills";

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
      <PageLayout title="Skill" maxWidth="4xl" backTo="/skills">
        <ErrorState
          title="Couldn't load skill"
          description={resource.loadError}
          action={
            <>
              <Button variant="outline" onClick={() => navigate("/skills")}>
                Back to skills
              </Button>
              <Button onClick={() => void resource.refresh()}>Retry</Button>
            </>
          }
        />
      </PageLayout>
    );
  }

  if (!skill) {
    return (
      <PageLayout title="Skill" maxWidth="4xl" backTo="/skills">
        <SkeletonList />
      </PageLayout>
    );
  }

  const dirty = form.description !== skill.description || form.body !== skill.body;

  const save = async () => {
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

  const breadcrumb = (
    <Breadcrumbs page={skill.name}>
      <Link to="/skills">Skills</Link>
    </Breadcrumbs>
  );

  return (
    <PageLayout
      title={skill.name}
      breadcrumb={breadcrumb}
      maxWidth="4xl"
      backTo="/skills"
      actions={
        <>
          <Button
            variant="ghost"
            className="text-destructive"
            disabled={deleting}
            onClick={() => void remove()}
          >
            <Trash2 className="size-4" />
            Delete
          </Button>
          <Button onClick={() => void save()} disabled={!dirty || saving}>
            Save changes
          </Button>
        </>
      }
    >
      <LeaveGuard when={dirty && !deleting} />
      <SkillDetailsCard skill={skill} form={form} setForm={setForm} />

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

      <SkillInstructions form={form} setForm={setForm} />

      <Section title="Files" meta={`${skill.files.length} bundled`}>
        <SkillFileList files={skill.files} />
      </Section>

      <SkillHistory skill={skill} onRestored={restored} />
    </PageLayout>
  );
}
