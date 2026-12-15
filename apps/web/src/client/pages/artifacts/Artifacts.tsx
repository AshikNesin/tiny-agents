import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FileText, Layers, Search } from "lucide-react";
import { Card } from "@groot/ui/card";
import { EmptyState } from "@groot/ui/empty-state";
import { cn } from "@groot/ui/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { ArtifactListItem } from "../../../shared/api/artifacts";
import { ResourceView } from "../../components/ResourceView";
import { SearchField } from "../../components/library";
import { ArtifactPanel } from "../../components/artifacts/ArtifactPanel";
import { ARTIFACT_ICONS } from "../../components/artifacts/ArtifactCard";
import { useArtifactLibrary } from "../../queries/artifacts";
import { useArtifactPanel } from "../../store/artifacts";
import { artifactRawUrl } from "../../lib/artifacts-api";

const ALL_BOTS = "all";
const ARTIFACT_PARAM = "artifact";

function matches(artifact: ArtifactListItem, query: string, botId: string): boolean {
  if (botId !== ALL_BOTS && artifact.botId !== botId) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [artifact.title, artifact.name, artifact.botName, artifact.slug].some((text) =>
    text.toLowerCase().includes(q),
  );
}

const PICTURE_KINDS = new Set(["image", "svg"]);

function ArtifactThumb({
  artifact,
  icon: Icon,
}: {
  artifact: ArtifactListItem;
  icon: typeof FileText;
}) {
  const picture = PICTURE_KINDS.has(artifact.kind);
  return (
    <span
      data-testid="artifact-thumb"
      className="relative flex h-24 w-full overflow-hidden border-b border-border bg-muted/50 text-muted-foreground"
    >
      {picture ? (
        <img
          src={artifactRawUrl(artifact.botId, artifact.id, artifact.headSeq)}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ) : artifact.preview ? (
        <span
          className={cn(
            "block w-full px-3 py-2.5 text-[11px] leading-[1.45] whitespace-pre-wrap break-words [mask-image:linear-gradient(to_bottom,black_60%,transparent)]",
            (artifact.kind === "code" || artifact.kind === "mermaid") && "font-mono whitespace-pre",
          )}
        >
          {artifact.preview}
        </span>
      ) : (
        <span className="flex w-full items-start gap-2 px-3 py-2.5">
          <Icon className="mt-px size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 font-mono text-xs break-all">{artifact.name}</span>
        </span>
      )}
    </span>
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

  const [params, setParams] = useSearchParams();
  const linked = params.get(ARTIFACT_PARAM);
  useEffect(() => {
    if (!linked || all === null) return;
    const found = all.find((artifact) => artifact.id === linked);
    if (found) {
      setOpenBot(found.botId);
      show({ artifactId: found.id, seq: found.headSeq });
    }
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(ARTIFACT_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [linked, all, show, setParams]);

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <PageLayout
          title="Artifacts"
          maxWidth="5xl"
          actions={
            bots.length > 1 && (
              <Select value={botId} onValueChange={(value) => setBotId(String(value ?? ALL_BOTS))}>
                <SelectTrigger size="sm" className="border-transparent" aria-label="Bot">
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
            )
          }
        >
          <div className="space-y-4">
            {all !== null && all.length > 0 && (
              <SearchField value={query} onChange={setQuery} label="Search artifacts" />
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
                  <ul
                    role="list"
                    data-testid="artifact-library"
                    className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3"
                  >
                    {shown.map((artifact) => {
                      const Icon = ARTIFACT_ICONS[artifact.kind] ?? FileText;
                      const selected = open?.artifactId === artifact.id;
                      return (
                        <li key={artifact.id}>
                          <Card
                            className={cn(
                              "gap-0 p-0 hover:ring-muted-foreground/40",
                              selected && "ring-muted-foreground/60",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => openArtifact(artifact)}
                              aria-current={selected ? "true" : undefined}
                              className="flex w-full flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                            >
                              <ArtifactThumb artifact={artifact} icon={Icon} />
                              <span className="block w-full px-3 py-2.5">
                                <span className="block truncate text-sm text-foreground">
                                  {artifact.title}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {artifact.botName} · {artifact.kind} ·{" "}
                                  {formatRelativeTime(artifact.updatedAt)}
                                </span>
                              </span>
                            </button>
                          </Card>
                        </li>
                      );
                    })}
                  </ul>
                );
              }}
            </ResourceView>
          </div>
        </PageLayout>
      </div>
      {open && openBot && <ArtifactPanel botId={openBot} owner chatLink />}
    </div>
  );
}
