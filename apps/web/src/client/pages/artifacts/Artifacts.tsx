import { useEffect, useMemo, useState } from "react";
import { FileText, Layers, Search } from "lucide-react";
import { Input } from "@groot/ui/input";
import { Card } from "@groot/ui/card";
import { EmptyState } from "@groot/ui/empty-state";
import { listRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { ArtifactListItem } from "../../../shared/api/artifacts";
import { ResourceView } from "../../components/ResourceView";
import { ArtifactPanel } from "../../components/artifacts/ArtifactPanel";
import { ARTIFACT_ICONS } from "../../components/artifacts/ArtifactCard";
import { useArtifactLibrary } from "../../queries/artifacts";
import { useArtifactPanel } from "../../store/artifacts";

const ALL_BOTS = "all";

function matches(artifact: ArtifactListItem, query: string, botId: string): boolean {
  if (botId !== ALL_BOTS && artifact.botId !== botId) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [artifact.title, artifact.name, artifact.botName, artifact.slug].some((text) =>
    text.toLowerCase().includes(q),
  );
}

export function ArtifactsPage() {
  const resource = useArtifactLibrary();
  const all = resource.latest ?? null;
  const [query, setQuery] = useState("");
  const [botId, setBotId] = useState(ALL_BOTS);
  const [openBot, setOpenBot] = useState<string | null>(null);
  const open = useArtifactPanel((s) => s.open);
  const show = useArtifactPanel((s) => s.show);
  const close = useArtifactPanel((s) => s.close);

  useEffect(() => {
    close();
    return close;
  }, [close]);

  const bots = useMemo(() => {
    const names = new Map<string, string>();
    for (const artifact of all ?? []) names.set(artifact.botId, artifact.botName);
    return [...names].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all]);

  const openArtifact = (artifact: ArtifactListItem) => {
    setOpenBot(artifact.botId);
    show({ artifactId: artifact.id, seq: artifact.headSeq });
  };

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <PageLayout
          title="Artifacts"
          description="Every document, page and diagram your bots have made."
          maxWidth="4xl"
        >
          {all !== null && all.length > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search artifacts"
                aria-label="Search artifacts"
                maxLength={200}
                className="sm:flex-1"
              />
              {bots.length > 1 && (
                <Select
                  value={botId}
                  onValueChange={(value) => setBotId(String(value ?? ALL_BOTS))}
                >
                  <SelectTrigger className="sm:w-48" aria-label="Bot">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_BOTS}>All bots</SelectItem>
                    {bots.map(([id, name]) => (
                      <SelectItem key={id} value={id}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <ResourceView resource={resource} failedTitle="Couldn't load artifacts">
            {(artifacts) => {
              const shown = artifacts.filter((a) => matches(a, query, botId));
              if (artifacts.length === 0) {
                return (
                  <EmptyState
                    icon={Layers}
                    title="No artifacts yet"
                    description="When a bot writes a report, page or diagram for you, it shows up here."
                  />
                );
              }
              if (shown.length === 0) {
                return (
                  <EmptyState
                    icon={Search}
                    title="No matching artifacts"
                    description="Try a different search or bot."
                  />
                );
              }
              return (
                <Card className="divide-y overflow-hidden p-0">
                  <ul role="list" data-testid="artifact-library">
                    {shown.map((artifact) => {
                      const Icon = ARTIFACT_ICONS[artifact.kind] ?? FileText;
                      const selected = open?.artifactId === artifact.id;
                      return (
                        <li key={artifact.id}>
                          <button
                            type="button"
                            onClick={() => openArtifact(artifact)}
                            aria-current={selected ? "true" : undefined}
                            className={cn(
                              listRowClass,
                              "flex w-full items-center gap-3 text-left",
                              selected && "bg-muted",
                            )}
                          >
                            <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-xl">
                              <Icon className="size-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium">{artifact.title}</p>
                              <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                                <span className="truncate">{artifact.name}</span>
                                <span aria-hidden="true">·</span>
                                <span>{artifact.botName}</span>
                                <span aria-hidden="true">·</span>
                                <span>v{artifact.headSeq}</span>
                                <span aria-hidden="true">·</span>
                                <span>updated {formatRelativeTime(artifact.updatedAt)}</span>
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </Card>
              );
            }}
          </ResourceView>
        </PageLayout>
      </div>
      {open && openBot && <ArtifactPanel botId={openBot} owner />}
    </div>
  );
}
