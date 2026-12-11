import { useState } from "react";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Button } from "@groot/ui/button";
import { metaLabelClass } from "@groot/ui/typography";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import { Section } from "@groot/shell/components/layout/Section";
import type { Skill, SkillRevisionSource } from "../../../../shared/api/skills";
import { errorMessage } from "../../../lib/errors";
import { useSkillMutations, useSkillRevisions } from "../../../queries/skills";

const SOURCE_LABELS: Record<SkillRevisionSource, string> = {
  user: "You",
  tool: "Bot",
  restore: "Restored",
  migration: "Before history",
};

export function SkillHistory({
  skill,
  onRestored,
}: {
  skill: Skill;
  onRestored: (skill: Skill) => void;
}) {
  const { data } = useSkillRevisions(skill.id);
  const { restore } = useSkillMutations();
  const [restoring, setRestoring] = useState<number | null>(null);
  const revisions = data ?? [];

  const restoreTo = async (revision: number) => {
    setRestoring(revision);
    try {
      onRestored(await restore.mutateAsync({ id: skill.id, revision }));
      toast.success(`Restored revision ${revision}`);
    } catch (error) {
      toast.error(errorMessage(error, "Restore failed"));
    } finally {
      setRestoring(null);
    }
  };

  return (
    <Section title="History" meta={`revision ${skill.revision}`}>
      {revisions.length === 0 ? (
        <p className="text-muted-foreground text-sm">No revisions recorded yet.</p>
      ) : (
        <div className="space-y-3">
          {revisions.map((rev) => (
            <div key={rev.id} className="space-y-1.5 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className={metaLabelClass}>
                  v{rev.revision} · {SOURCE_LABELS[rev.source]}
                </span>
                <span className="text-muted-foreground">{formatRelativeTime(rev.createdAt)}</span>
              </div>
              {rev.reason && <p className="text-xs font-medium">{rev.reason}</p>}
              <pre className="bg-muted/50 max-h-32 overflow-auto rounded p-2 font-mono text-xs whitespace-pre-wrap">
                {rev.body || "(empty)"}
              </pre>
              {rev.revision !== skill.revision && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={restoring !== null}
                  onClick={() => void restoreTo(rev.revision)}
                >
                  <RotateCcw className="size-3.5" />
                  {restoring === rev.revision ? "Restoring…" : `Restore v${rev.revision}`}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
