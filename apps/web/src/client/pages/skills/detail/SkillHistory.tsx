import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import { Section } from "@groot/shell/components/layout/Section";
import type { Skill, SkillRevisionSource } from "../../../../shared/api/skills";
import { errorMessage } from "../../../lib/errors";
import { codeBlockClass, rowsClass } from "../../../components/library";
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
        <p className="text-sm text-muted-foreground">No revisions recorded yet.</p>
      ) : (
        <ul role="list" className={rowsClass}>
          {revisions.map((rev) => (
            <li key={rev.id} className="space-y-2 py-3">
              <div className="flex min-h-7 items-center gap-2">
                <span className="text-sm text-foreground">
                  v{rev.revision} · {SOURCE_LABELS[rev.source]}
                </span>
                <span className="text-xs text-muted-foreground">
                  {formatRelativeTime(rev.createdAt)}
                </span>
                {rev.revision !== skill.revision && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ml-auto"
                    disabled={restoring !== null}
                    onClick={() => void restoreTo(rev.revision)}
                  >
                    {restoring === rev.revision ? "Restoring…" : `Restore v${rev.revision}`}
                  </Button>
                )}
              </div>
              {rev.reason && <p className="text-xs text-muted-foreground">{rev.reason}</p>}
              <pre className={cn(codeBlockClass, "max-h-32")}>{rev.body || "(empty)"}</pre>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
