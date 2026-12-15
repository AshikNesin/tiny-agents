import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Plus, Search, Sparkles } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { Skill } from "../../../shared/api/skills";
import { useSkills } from "../../queries/skills";
import { ResourceView } from "../../components/ResourceView";
import { SearchField, rowClass, rowsClass } from "../../components/library";
import { CreateSkillDialog } from "../../components/skills/CreateSkillDialog";
import { ImportSkillDialog } from "../../components/skills/ImportSkillDialog";
import { SkillDetail } from "./SkillDetail";
import { useOpenNewFromUrl } from "../../lib/open-from-url";

export function SkillsPage() {
  const { id } = useParams();
  return id ? <SkillDetail id={id} /> : <SkillsList />;
}

function usedBy(skill: Skill): string {
  if (skill.allBots) return "every bot";
  if (skill.botIds.length === 0) return "unused";
  return skill.botIds.length === 1 ? "1 bot" : `${skill.botIds.length} bots`;
}

function SkillsList() {
  const navigate = useNavigate();
  const resource = useSkills();
  const skills = resource.latest ?? null;
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  useOpenNewFromUrl(() => setCreateOpen(true));
  const [importOpen, setImportOpen] = useState(false);

  const matching = (all: Skill[]) => {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (skill) =>
        skill.name.toLowerCase().includes(q) || skill.description.toLowerCase().includes(q),
    );
  };

  const onCreated = (skill: Skill) => {
    setCreateOpen(false);
    setImportOpen(false);
    navigate(`/skills/${skill.id}`);
  };

  return (
    <PageLayout
      title="Skills"
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={() => setImportOpen(true)}>
            Import
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus />
            New skill
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {skills !== null && skills.length > 0 && (
          <SearchField value={query} onChange={setQuery} label="Search skills" />
        )}

        <ResourceView resource={resource} failedTitle="Couldn't load skills">
          {(all) => {
            const filtered = matching(all);
            if (all.length === 0) {
              return (
                <EmptyState
                  icon={Sparkles}
                  title="No skills yet"
                  description="A skill is a set of instructions a bot loads when a task needs it."
                  action={
                    <Button size="sm" onClick={() => setCreateOpen(true)}>
                      New skill
                    </Button>
                  }
                />
              );
            }
            if (filtered.length === 0) {
              return (
                <EmptyState
                  icon={Search}
                  title="No matching skills"
                  description={`Nothing matches "${query.trim()}". Try a different search.`}
                />
              );
            }
            return (
              <ul role="list" className={rowsClass}>
                {filtered.map((skill) => (
                  <li key={skill.id}>
                    <Link to={`/skills/${skill.id}`} className={rowClass}>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-foreground">{skill.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {skill.description}
                        </p>
                      </div>
                      <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                        {usedBy(skill)}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground/70 tabular-nums">
                        {formatRelativeTime(skill.updatedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            );
          }}
        </ResourceView>
      </div>

      <CreateSkillDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={onCreated} />
      <ImportSkillDialog open={importOpen} onOpenChange={setImportOpen} onInstalled={onCreated} />
    </PageLayout>
  );
}
