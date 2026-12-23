import { Link } from "react-router-dom";
import { Switch } from "@groot/ui/switch";
import type { SkillSummary } from "../contract";
import { toggleId, type BotDraft } from "../../../client/lib/bot-draft";
import { ReachRow } from "../../../client/components/bot-dialog/ReachRow";

export function SkillsSection({
  skills,
  draft,
  setDraft,
  onLeave,
}: {
  skills: SkillSummary[];
  draft: BotDraft;
  setDraft: (next: (current: BotDraft) => BotDraft) => void;
  onLeave: () => void;
}) {
  if (skills.length === 0) {
    return (
      <p className="py-2 text-sm text-muted-foreground">
        No skills yet.{" "}
        <Link
          to="/skills"
          onClick={onLeave}
          className="text-foreground underline underline-offset-4"
        >
          Create or import one
        </Link>
      </p>
    );
  }
  return (
    <div className="divide-y divide-border">
      <p className="pt-3 pb-1 text-xs text-muted-foreground/70">Skills</p>
      {skills.map((skill) => (
        <ReachRow key={skill.id} title={skill.name} detail={skill.description}>
          <Switch
            checked={draft.skillIds.includes(skill.id)}
            onCheckedChange={(checked) =>
              setDraft((current) => ({
                ...current,
                skillIds: toggleId(current.skillIds, skill.id, checked),
              }))
            }
            aria-label={`Assign ${skill.name}`}
          />
        </ReachRow>
      ))}
    </div>
  );
}
