import { useState } from "react";
import { toast } from "sonner";

import {
  Brain,
  ChevronRight,
  Download,
  FileText,
  History,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Textarea } from "@groot/ui/textarea";
import { Card } from "@groot/ui/card";
import { EmptyState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { cn } from "@groot/ui/lib/utils";
import { useConfirm } from "@groot/ui/primitives";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import { Switch } from "@groot/ui/switch";
import type { BotListEntry } from "../../../shared/api/bots";
import type { MemoryPageRecord, MemoryPageScope } from "../../../shared/api/memories";
import { memoriesApi } from "../../lib/memories-api";
import { errorMessage } from "../../lib/errors";
import { ResourceView } from "../../components/ResourceView";
import {
  useMemoryEnabled,
  useMemoryPageMutations,
  useMemoryPages,
  useSetMemoryEnabled,
} from "../../queries/memory";
import { NewTopicDialog, RevisionHistoryDialog, SOURCE_LABELS } from "./MemoryDialogs";

function matchesQuery(page: MemoryPageRecord | null, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (!page) return false;
  return (
    page.path.toLowerCase().includes(q) ||
    page.summary.toLowerCase().includes(q) ||
    page.content.toLowerCase().includes(q)
  );
}

export function MemoryPage() {
  const resource = useMemoryPages();
  const { refresh } = resource;
  const data = resource.latest ?? null;
  const bots = data?.bots ?? null;
  const memoryEnabled = useMemoryEnabled(bots ?? []);
  const setMemoryEnabled = useSetMemoryEnabled();
  const mutations = useMemoryPageMutations();
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState<MemoryPageRecord | null>(null);
  const [newTopic, setNewTopic] = useState<{
    scope: MemoryPageScope;
    botId: string | null;
    label: string;
  } | null>(null);
  const confirm = useConfirm();

  const toggleMemory = (botId: string, on: boolean) => {
    setMemoryEnabled(botId, on);
    setBusyId(`${botId}:toggle`);
    void mutations.setEnabled
      .mutateAsync({ botId, on })
      .then(() => refresh())
      .catch((error: unknown) => {
        setMemoryEnabled(botId, !on);
        toast.error(errorMessage(error, "Failed to update memory setting"));
      })
      .finally(() => setBusyId(null));
  };

  const runDream = async (bot: BotListEntry) => {
    setBusyId(`${bot.id}:dream`);
    try {
      const res = await mutations.dreamBot.mutateAsync(bot.id);
      if (res.changed > 0) {
        toast.success(
          `Consolidated ${res.changed} ${res.changed === 1 ? "page" : "pages"} for ${bot.name}`,
        );
        await refresh();
      } else {
        toast.info(res.skippedReason ?? `${bot.name} memory is already clean`);
      }
    } catch (error) {
      toast.error(errorMessage(error, "Consolidation failed"));
    } finally {
      setBusyId(null);
    }
  };

  const deleteTopic = async (page: MemoryPageRecord) => {
    const confirmed = await confirm({
      title: `Delete ${page.path}?`,
      description: "It is removed from memory. You can still inspect or restore it later.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;
    setBusyId(page.id);
    try {
      await mutations.deletePage.mutateAsync(page.id);
      toast.success(`Deleted ${page.path}`);
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete page"));
    } finally {
      setBusyId(null);
    }
  };

  const exportMarkdown = async () => {
    try {
      const res = await memoriesApi.exportAll();
      if (!res.markdown.trim()) {
        toast.info("Nothing to export yet");
        return;
      }
      const blob = new Blob([res.markdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `tiny-agents-memory-${new Date().toISOString().slice(0, 10)}.md`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(errorMessage(error, "Export failed"));
    }
  };

  const searching = query.trim() !== "";

  return (
    <PageLayout
      title="Memory"
      description="Markdown notes shared across every bot and per bot. Bots learn automatically as you chat; edit anything directly or undo any change."
      maxWidth="4xl"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search memory pages"
          aria-label="Search memories"
          maxLength={200}
          className="min-w-0 flex-1"
        />
        <Button variant="outline" size="sm" onClick={() => void exportMarkdown()}>
          <Download className="size-3.5" />
          Export .md
        </Button>
      </div>

      <ResourceView
        resource={resource}
        failedTitle="Couldn't load memories"
        loading={<SkeletonList rows={3} leading="circle" secondaryLine />}
      >
        {(ready) => {
          const { ownerPages, botPages, limits } = ready.pages;
          const userPage = ownerPages.find((p) => p.path === "USER.md") ?? null;
          const sharedTopics = ownerPages
            .filter((p) => p.path !== "USER.md")
            .filter((p) => matchesQuery(p, query));
          const showOwnerCore = !searching || matchesQuery(userPage, query);
          const visibleBots = ready.bots.filter((bot) => {
            if (!searching) return true;
            const pages = botPages[bot.id] ?? [];
            return pages.some((p) => matchesQuery(p, query));
          });
          const nothingFound =
            searching && !showOwnerCore && sharedTopics.length === 0 && visibleBots.length === 0;

          if (nothingFound) {
            return (
              <EmptyState
                icon={Search}
                title="No matching memory pages"
                description={`Nothing matches "${query.trim()}". Try a different search.`}
              />
            );
          }

          return (
            <div className="space-y-8">
              {(showOwnerCore || sharedTopics.length > 0) && (
                <section aria-label="Shared memory">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-medium">Shared across all bots</h2>
                      <p className="text-muted-foreground text-xs">
                        Loaded into every bot so you never have to repeat who you are.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setNewTopic({
                          scope: "owner",
                          botId: null,
                          label: "shared across all bots",
                        })
                      }
                    >
                      <Plus className="size-3.5" />
                      New shared topic
                    </Button>
                  </div>
                  <div className="mt-3 space-y-3">
                    {showOwnerCore && (
                      <CoreMarkdownCard
                        path="USER.md"
                        scope="owner"
                        botId={null}
                        page={userPage}
                        charLimit={limits.userMd}
                        placeholder="Who you are, preferences, timezone, communication style, standing rules…"
                        onSaved={refresh}
                        onHistory={(p) => setHistoryPage(p)}
                      />
                    )}
                    {sharedTopics.length > 0 && (
                      <TopicList
                        pages={sharedTopics}
                        busyId={busyId}
                        onSaved={refresh}
                        onHistory={(p) => setHistoryPage(p)}
                        onDelete={(p) => void deleteTopic(p)}
                      />
                    )}
                  </div>
                </section>
              )}

              {ready.bots.length === 0 ? (
                <EmptyState
                  icon={Brain}
                  title="No bots yet"
                  description="Create a bot to give it its own MEMORY.md and topic pages."
                />
              ) : (
                visibleBots.map((bot) => {
                  const pages = botPages[bot.id] ?? [];
                  const memoryMd = pages.find((p) => p.path === "MEMORY.md") ?? null;
                  const topics = pages
                    .filter((p) => p.path !== "MEMORY.md")
                    .filter((p) => matchesQuery(p, query));
                  const showCore = !searching || matchesQuery(memoryMd, query);
                  return (
                    <section key={bot.id} aria-label={`${bot.name} memory`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <h2 className="truncate text-sm font-medium">{bot.name}</h2>
                          <span className="text-muted-foreground text-xs">
                            {topics.length === 0
                              ? "Core only"
                              : `${topics.length} ${topics.length === 1 ? "topic" : "topics"}`}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={
                              busyId === `${bot.id}:dream` || memoryEnabled[bot.id] === false
                            }
                            onClick={() => void runDream(bot)}
                          >
                            <Sparkles className="size-3.5" />
                            Dream
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setNewTopic({ scope: "bot", botId: bot.id, label: bot.name })
                            }
                          >
                            <Plus className="size-3.5" />
                            New topic
                          </Button>
                          <MemorySwitch
                            botName={bot.name}
                            memoryEnabled={memoryEnabled[bot.id]}
                            busy={busyId === `${bot.id}:toggle`}
                            onToggle={(on) => toggleMemory(bot.id, on)}
                          />
                        </div>
                      </div>
                      {memoryEnabled[bot.id] === false && (
                        <p className="text-muted-foreground mt-1 text-xs">
                          Off. This bot no longer learns from chats or reads memory.
                        </p>
                      )}
                      <div className="mt-3 space-y-3">
                        {showCore && (
                          <CoreMarkdownCard
                            path="MEMORY.md"
                            scope="bot"
                            botId={bot.id}
                            page={memoryMd}
                            charLimit={limits.memoryMd}
                            placeholder={`Durable notes and decisions for ${bot.name}…`}
                            onSaved={refresh}
                            onHistory={(p) => setHistoryPage(p)}
                          />
                        )}
                        {topics.length > 0 && (
                          <TopicList
                            pages={topics}
                            busyId={busyId}
                            onSaved={refresh}
                            onHistory={(p) => setHistoryPage(p)}
                            onDelete={(p) => void deleteTopic(p)}
                          />
                        )}
                      </div>
                    </section>
                  );
                })
              )}
            </div>
          );
        }}
      </ResourceView>

      <NewTopicDialog
        target={newTopic}
        onOpenChange={(open) => {
          if (!open) setNewTopic(null);
        }}
        onCreated={async () => {
          setNewTopic(null);
          await refresh();
        }}
      />

      <RevisionHistoryDialog
        page={historyPage}
        onOpenChange={(open) => {
          if (!open) setHistoryPage(null);
        }}
        onUndone={async () => {
          setHistoryPage(null);
          await refresh();
        }}
      />
    </PageLayout>
  );
}

function BudgetBar({ count, limit }: { count: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((count / limit) * 100)) : 0;
  const over = count > limit;
  return (
    <div className="flex items-center gap-2">
      <div className="bg-muted h-1.5 w-20 overflow-hidden rounded-full">
        <div
          className={cn("h-full", over ? "bg-destructive" : "bg-primary")}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span
        className={cn("text-xs tabular-nums", over ? "text-destructive" : "text-muted-foreground")}
      >
        {count.toLocaleString()}/{limit.toLocaleString()}
      </span>
    </div>
  );
}

function CoreMarkdownCard({
  path,
  scope,
  botId,
  page,
  charLimit,
  placeholder,
  onSaved,
  onHistory,
}: {
  path: string;
  scope: MemoryPageScope;
  botId: string | null;
  page: MemoryPageRecord | null;
  charLimit: number;
  placeholder: string;
  onSaved: () => Promise<void>;
  onHistory: (page: MemoryPageRecord) => void;
}) {
  const [draft, setDraft] = useState(page?.content ?? "");
  const [loadedKey, setLoadedKey] = useState<string>(
    `${page?.id ?? "none"}:${page?.revision ?? 0}`,
  );
  const [saving, setSaving] = useState(false);
  const { savePage } = useMemoryPageMutations();

  const currentKey = `${page?.id ?? "none"}:${page?.revision ?? 0}`;
  if (currentKey !== loadedKey) {
    setLoadedKey(currentKey);
    setDraft(page?.content ?? "");
  }

  const dirty = draft !== (page?.content ?? "");
  const overLimit = draft.trim().length > charLimit;

  const save = async () => {
    setSaving(true);
    try {
      const res = await savePage.mutateAsync({
        scope,
        botId,
        path,
        content: draft,
        expectedRevision: page?.revision,
      });
      toast.success(res.redacted ? `Saved ${path} (secrets redacted)` : `Saved ${path}`);
      await onSaved();
    } catch (error) {
      toast.error(errorMessage(error, `Failed to save ${path}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="text-muted-foreground size-4" />
          <span className="font-mono text-xs font-medium">{path}</span>
          {page && (
            <span className="text-muted-foreground text-xs">
              {SOURCE_LABELS[page.lastSource]} · {formatRelativeTime(page.updatedAt)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <BudgetBar count={draft.trim().length} limit={charLimit} />
          {page && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onHistory(page)}
              aria-label={`History for ${path}`}
            >
              <History className="size-3.5" />
              History
            </Button>
          )}
        </div>
      </div>
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={Math.max(3, Math.min(12, draft.split("\n").length + 1))}
        placeholder={placeholder}
        aria-label={path}
        className="font-mono text-[0.9em] leading-relaxed"
      />
      {dirty && (
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setDraft(page?.content ?? "")}>
            Reset
          </Button>
          <Button size="sm" disabled={saving || overLimit} onClick={() => void save()}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
    </Card>
  );
}

function TopicList({
  pages,
  busyId,
  onSaved,
  onHistory,
  onDelete,
}: {
  pages: MemoryPageRecord[];
  busyId: string | null;
  onSaved: () => Promise<void>;
  onHistory: (page: MemoryPageRecord) => void;
  onDelete: (page: MemoryPageRecord) => void;
}) {
  return (
    <Card className="divide-y overflow-hidden p-0">
      <ul role="list">
        {pages.map((page) => (
          <TopicRow
            key={page.id}
            page={page}
            busy={busyId === page.id}
            onSaved={onSaved}
            onHistory={() => onHistory(page)}
            onDelete={() => onDelete(page)}
          />
        ))}
      </ul>
    </Card>
  );
}

function TopicRow({
  page,
  busy,
  onSaved,
  onHistory,
  onDelete,
}: {
  page: MemoryPageRecord;
  busy: boolean;
  onSaved: () => Promise<void>;
  onHistory: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(page.content);
  const [loadedRev, setLoadedRev] = useState(page.revision);
  const [saving, setSaving] = useState(false);
  const { savePage } = useMemoryPageMutations();

  if (page.revision !== loadedRev) {
    setLoadedRev(page.revision);
    setDraft(page.content);
  }

  const dirty = draft !== page.content;

  const save = async () => {
    setSaving(true);
    try {
      const res = await savePage.mutateAsync({
        scope: page.scope,
        botId: page.botId,
        path: page.path,
        content: draft,
        expectedRevision: page.revision,
      });
      toast.success(res.redacted ? `Saved ${page.path} (secrets redacted)` : `Saved ${page.path}`);
      await onSaved();
    } catch (error) {
      toast.error(errorMessage(error, `Failed to save ${page.path}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
        >
          <ChevronRight
            className={cn(
              "text-muted-foreground mt-0.5 size-4 shrink-0 transition-transform",
              open && "rotate-90",
            )}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-medium">{page.path}</span>
              <span className="text-muted-foreground text-xs">
                {SOURCE_LABELS[page.lastSource]} · {formatRelativeTime(page.updatedAt)}
              </span>
            </div>
            {page.summary && (
              <p className="text-muted-foreground mt-0.5 truncate text-xs">{page.summary}</p>
            )}
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onHistory}
            aria-label={`History for ${page.path}`}
          >
            <History className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-destructive"
            disabled={busy}
            onClick={onDelete}
            aria-label={`Delete ${page.path}`}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>
      {open && (
        <div className="mt-3 space-y-2 pl-6">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={Math.max(4, Math.min(14, draft.split("\n").length + 1))}
            aria-label={page.path}
            className="font-mono text-[0.9em] leading-relaxed"
          />
          <div className="flex items-center justify-between gap-2">
            <BudgetBar count={draft.trim().length} limit={page.charLimit} />
            {dirty && (
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setDraft(page.content)}>
                  Reset
                </Button>
                <Button
                  size="sm"
                  disabled={saving || draft.trim().length > page.charLimit}
                  onClick={() => void save()}
                >
                  {saving ? "Saving…" : "Save"}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function MemorySwitch({
  botName,
  memoryEnabled,
  busy,
  onToggle,
}: {
  botName: string;
  memoryEnabled: boolean | undefined;
  busy: boolean;
  onToggle: (on: boolean) => void;
}) {
  const on = memoryEnabled ?? true;
  return (
    <label className="text-muted-foreground flex items-center gap-2 text-xs">
      <span aria-hidden>{on ? "Learns from chats" : "Not learning"}</span>
      <Switch
        checked={on}
        disabled={busy}
        onCheckedChange={onToggle}
        aria-label={on ? `Turn off memory for ${botName}` : `Turn on memory for ${botName}`}
      />
    </label>
  );
}
