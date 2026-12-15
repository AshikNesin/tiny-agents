import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { Brain, ChevronRight, History, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Textarea } from "@groot/ui/textarea";
import { EmptyState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { cn } from "@groot/ui/lib/utils";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import { Switch } from "@groot/ui/switch";
import type { BotListEntry } from "../../../shared/api/bots";
import type { MemoryPageRecord, MemoryPageScope } from "../../../shared/api/memories";
import { memoriesApi } from "../../lib/memories-api";
import { errorMessage } from "../../lib/errors";
import { isModEnter } from "../../lib/form-keys";
import { ResourceView } from "../../components/ResourceView";
import { SearchField, rowsClass, sectionLabelClass } from "../../components/library";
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
  const [showQuiet, setShowQuiet] = useState(false);
  const focusBot = useSearchParams()[0].get("bot");
  const loaded = data !== null;
  useEffect(() => {
    if (!loaded || !focusBot) return;
    document
      .getElementById(`memory-bot-${focusBot}`)
      ?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [loaded, focusBot]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState<MemoryPageRecord | null>(null);
  const [newTopic, setNewTopic] = useState<{
    scope: MemoryPageScope;
    botId: string | null;
    label: string;
  } | null>(null);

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
          `Tidied ${res.changed} ${res.changed === 1 ? "page" : "pages"} for ${bot.name}`,
        );
        await refresh();
      } else {
        toast.info(res.skippedReason ?? `${bot.name} memory is already clean`);
      }
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't tidy up the memory"));
    } finally {
      setBusyId(null);
    }
  };

  const undoDelete = async (page: MemoryPageRecord) => {
    try {
      await mutations.undoPage.mutateAsync(page.id);
      toast.success(`Restored ${page.path}`);
      await refresh();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't restore the page"));
    }
  };

  const deleteTopic = async (page: MemoryPageRecord) => {
    setBusyId(page.id);
    try {
      await mutations.deletePage.mutateAsync(page.id);
      toast.success(`Deleted ${page.path}`, {
        action: { label: "Undo", onClick: () => void undoDelete(page) },
      });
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
      actions={
        <Button variant="ghost" size="sm" onClick={() => void exportMarkdown()}>
          Export
        </Button>
      }
    >
      <div className="space-y-6">
        <SearchField value={query} onChange={setQuery} label="Search memories" />

        <ResourceView
          resource={resource}
          failedTitle="Couldn't load memories"
          loading={<SkeletonList rows={4} leading="none" />}
        >
          {(ready) => {
            const { ownerPages, botPages, limits } = ready.pages;
            const userPage = ownerPages.find((p) => p.path === "USER.md") ?? null;
            const sharedTopics = ownerPages
              .filter((p) => p.path !== "USER.md")
              .filter((p) => matchesQuery(p, query));
            const showOwnerCore = !searching || matchesQuery(userPage, query);
            const remembers = (bot: BotListEntry) =>
              (botPages[bot.id] ?? []).some((p) => p.content.trim() !== "");
            const rank = (bot: BotListEntry) => (bot.isDefault ? 0 : remembers(bot) ? 1 : 2);
            const visibleBots = ready.bots
              .filter((bot) => {
                if (!searching) return true;
                const pages = botPages[bot.id] ?? [];
                return pages.some((p) => matchesQuery(p, query));
              })
              .toSorted((a, b) => rank(a) - rank(b));
            const quiet = visibleBots.filter((bot) => rank(bot) === 2 && bot.id !== focusBot);
            const quietBots = searching || showQuiet || quiet.length < 2 ? [] : quiet;
            const shownBots = visibleBots.filter((bot) => !quietBots.includes(bot));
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

            const rowActions = {
              onSaved: refresh,
              onHistory: setHistoryPage,
              onDelete: (page: MemoryPageRecord) => void deleteTopic(page),
            };

            return (
              <div className="space-y-8">
                {(showOwnerCore || sharedTopics.length > 0) && (
                  <section aria-label="Shared memory">
                    <SectionBar title="Shared" meta={topicCount(sharedTopics.length)}>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground"
                        aria-label="New shared topic"
                        title="New shared topic"
                        onClick={() =>
                          setNewTopic({
                            scope: "owner",
                            botId: null,
                            label: "shared across all bots",
                          })
                        }
                      >
                        <Plus />
                      </Button>
                    </SectionBar>
                    <ul role="list" className={rowsClass}>
                      {showOwnerCore && (
                        <MemoryRow
                          path="USER.md"
                          title="About you"
                          scope="owner"
                          botId={null}
                          page={userPage}
                          charLimit={limits.userMd}
                          placeholder="Who you are, preferences, timezone, communication style, standing rules…"
                          {...rowActions}
                        />
                      )}
                      {sharedTopics.map((page) => (
                        <MemoryRow
                          key={page.id}
                          path={page.path}
                          scope={page.scope}
                          botId={page.botId}
                          page={page}
                          charLimit={page.charLimit}
                          deletable
                          busy={busyId === page.id}
                          {...rowActions}
                        />
                      ))}
                    </ul>
                  </section>
                )}

                {ready.bots.length === 0 ? (
                  <EmptyState
                    icon={Brain}
                    title="No bots yet"
                    description="Each bot keeps its own MEMORY.md and topic pages here."
                  />
                ) : (
                  shownBots.map((bot) => {
                    const pages = botPages[bot.id] ?? [];
                    const memoryMd = pages.find((p) => p.path === "MEMORY.md") ?? null;
                    const topics = pages
                      .filter((p) => p.path !== "MEMORY.md")
                      .filter((p) => matchesQuery(p, query));
                    const showCore = !searching || matchesQuery(memoryMd, query);
                    const learning = memoryEnabled[bot.id] ?? true;
                    return (
                      <section
                        key={bot.id}
                        id={`memory-bot-${bot.id}`}
                        aria-label={`${bot.name} memory`}
                        className="scroll-mt-16"
                      >
                        <SectionBar title={bot.name} meta={topicCount(topics.length)}>
                          <label className="mr-1 flex items-center gap-2 text-xs text-muted-foreground">
                            <span aria-hidden>
                              {learning ? "Learns from chats" : "Not learning"}
                            </span>
                            <Switch
                              checked={learning}
                              disabled={busyId === `${bot.id}:toggle`}
                              onCheckedChange={(on) => toggleMemory(bot.id, on)}
                              aria-label={
                                learning
                                  ? `Turn off memory for ${bot.name}`
                                  : `Turn on memory for ${bot.name}`
                              }
                            />
                          </label>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground"
                            disabled={busyId === `${bot.id}:dream` || !learning}
                            title={
                              learning
                                ? "Merge repeated notes and drop stale ones in this bot's memory"
                                : "Turn on learning to tidy up"
                            }
                            onClick={() => void runDream(bot)}
                          >
                            Tidy up
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground"
                            aria-label={`New topic for ${bot.name}`}
                            title="New topic"
                            onClick={() =>
                              setNewTopic({ scope: "bot", botId: bot.id, label: bot.name })
                            }
                          >
                            <Plus />
                          </Button>
                        </SectionBar>
                        <ul role="list" className={rowsClass}>
                          {showCore && (
                            <MemoryRow
                              path="MEMORY.md"
                              title={`What ${bot.name} remembers`}
                              defaultOpen={bot.id === focusBot}
                              scope="bot"
                              botId={bot.id}
                              page={memoryMd}
                              charLimit={limits.memoryMd}
                              placeholder={`Durable notes and decisions for ${bot.name}…`}
                              {...rowActions}
                            />
                          )}
                          {topics.map((page) => (
                            <MemoryRow
                              key={page.id}
                              path={page.path}
                              scope={page.scope}
                              botId={page.botId}
                              page={page}
                              charLimit={page.charLimit}
                              deletable
                              busy={busyId === page.id}
                              {...rowActions}
                            />
                          ))}
                        </ul>
                      </section>
                    );
                  })
                )}
                {quietBots.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowQuiet(true)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-sm text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/70" />
                    {`${quietBots.length} bots remember nothing yet`}
                  </button>
                )}
              </div>
            );
          }}
        </ResourceView>
      </div>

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

function topicCount(count: number): string | null {
  if (count === 0) return null;
  return count === 1 ? "1 topic" : `${count} topics`;
}

function SectionBar({
  title,
  meta,
  children,
}: {
  title: string;
  meta: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-center gap-2 border-b border-border pb-1">
      <h2 className={cn(sectionLabelClass, "min-w-0 truncate")}>{title}</h2>
      {meta && <span className="shrink-0 text-xs text-muted-foreground/70">{meta}</span>}
      <div className="ml-auto flex shrink-0 items-center gap-0.5">{children}</div>
    </div>
  );
}

function MemoryRow({
  path,
  title,
  defaultOpen = false,
  scope,
  botId,
  page,
  charLimit,
  placeholder,
  deletable = false,
  busy = false,
  onSaved,
  onHistory,
  onDelete,
}: {
  path: string;
  title?: string;
  defaultOpen?: boolean;
  scope: MemoryPageScope;
  botId: string | null;
  page: MemoryPageRecord | null;
  charLimit: number;
  placeholder?: string;
  deletable?: boolean;
  busy?: boolean;
  onSaved: () => Promise<void>;
  onHistory: (page: MemoryPageRecord) => void;
  onDelete: (page: MemoryPageRecord) => void;
}) {
  const saved = page?.content ?? "";
  const currentKey = `${page?.id ?? "none"}:${page?.revision ?? 0}`;
  const [open, setOpen] = useState(defaultOpen);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(saved);
  const [loadedKey, setLoadedKey] = useState(currentKey);
  const [saving, setSaving] = useState(false);
  const { savePage } = useMemoryPageMutations();

  if (currentKey !== loadedKey) {
    setLoadedKey(currentKey);
    setDraft(saved);
  }

  const dirty = draft !== saved;
  const count = draft.trim().length;
  const over = count > charLimit;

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

  const cancel = () => {
    setDraft(saved);
    setOpen(false);
  };

  return (
    <li>
      <div className="group flex min-h-11 items-center gap-1 rounded-lg pr-1 hover:bg-muted/60">
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronRight
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground/70 transition-transform",
              open && "rotate-90",
            )}
          />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "block truncate text-foreground",
                title ? "text-sm" : "font-mono text-[13px]",
              )}
            >
              {title ?? path}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {page
                ? [
                    title ? path : "",
                    page.summary,
                    `${SOURCE_LABELS[page.lastSource]} ${formatRelativeTime(page.updatedAt)}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : title
                  ? `${path} · Empty`
                  : "Empty"}
            </span>
          </span>
          <span
            className={cn(
              "shrink-0 text-xs tabular-nums",
              over ? "text-destructive" : "text-muted-foreground/70",
            )}
          >
            {count.toLocaleString()} / {charLimit.toLocaleString()}
          </span>
        </button>
        {page && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            onClick={() => onHistory(page)}
            aria-label={`History for ${path}`}
            title="History"
          >
            <History />
          </Button>
        )}
        {page && deletable && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive"
            disabled={busy}
            onClick={() => onDelete(page)}
            aria-label={`Delete ${path}`}
            title="Delete"
          >
            <Trash2 />
          </Button>
        )}
      </div>
      {open && (
        <div className="space-y-2 pt-1 pb-3 pl-7.5">
          <Textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (isModEnter(e)) {
                e.preventDefault();
                if (dirty && !saving && !over) void save();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cancel();
                toggleRef.current?.focus();
              }
            }}
            rows={Math.max(4, Math.min(16, draft.split("\n").length + 1))}
            placeholder={placeholder}
            aria-label={path}
            className="font-mono text-[13px] leading-relaxed"
          />
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={cancel}>
              Cancel
            </Button>
            <Button size="sm" disabled={!dirty || saving || over} onClick={() => void save()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
