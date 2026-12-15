import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Calendar,
  CheckSquare,
  Sparkles,
  Star,
  Users,
} from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import {
  CommandMenu,
  CommandMenuDialog,
  CommandMenuEmpty,
  CommandMenuFooter,
  CommandMenuInput,
  CommandMenuItem,
  CommandMenuList,
  CommandMenuTabs,
  defaultCommandMenuFilter,
  type CommandMenuItemData,
  type CommandMenuTab,
} from "@groot/ui/command-menu";
import { cn } from "@groot/ui/lib/utils";
import type { BotListEntry } from "../../../shared/api/bots";
import type { TaskHandOver } from "../../../shared/api/tasks";
import { errorMessage } from "../../lib/errors";
import { parseQuickTask, type QuickTask } from "../../lib/task-quick-add";
import { TASKS_KEY } from "../../lib/tasks-api";
import { formatDue } from "../../pages/tasks/task-dates";
import { DEFAULT_BOT_HINT, defaultFirst } from "../DefaultBotMark";
import { useTaskMutations } from "../../queries/tasks";

const ALL_TAB = "all";
const QUICK_PREFIX = "quick::";
const QUICK_HAND_OVER = `${QUICK_PREFIX}hand-over`;
const QUICK_PICK_BOT = `${QUICK_PREFIX}pick-bot`;
const QUICK_ADD_TODO = `${QUICK_PREFIX}add-todo`;

const HAND_OVER_TOAST: Record<TaskHandOver["routed"], (bot: string) => string> = {
  chosen: (bot) => `Handed to ${bot}`,
  matched: (bot) => `Handed to ${bot}, the closest match`,
  default: (bot) => `Handed to ${bot}, your default bot`,
  usual: (bot) => `Handed to ${bot}, who takes most of your work`,
};

const PRIORITY_STYLE: Record<
  NonNullable<QuickTask["priority"]>,
  { label: string; className: string }
> = {
  high: { label: "High", className: "bg-destructive/15 text-destructive" },
  medium: { label: "Medium", className: "bg-warning/15 text-warning" },
  low: { label: "Low", className: "bg-muted text-muted-foreground" },
};

function PreviewPill({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CommandPalette({
  groups,
  bots,
  restricted,
}: {
  groups: readonly CommandGroupEntry[];
  bots: readonly BotListEntry[];
  restricted: boolean;
}) {
  const open = useCommandPaletteStore((state) => state.open);
  const setOpen = useCommandPaletteStore((state) => state.setOpen);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutations = useTaskMutations();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState(ALL_TAB);
  const [handOverDraft, setHandOverDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setTab(ALL_TAB);
      setHandOverDraft(null);
      setBusy(false);
    }
  }, [open]);

  const trimmed = query.trim();
  const parsedTodo = useMemo(
    () => (trimmed && !restricted && handOverDraft === null ? parseQuickTask(trimmed) : null),
    [trimmed, restricted, handOverDraft],
  );

  const runHandOver = useCallback(
    async (text: string, botId?: string) => {
      const request = text.trim();
      if (!request || busy) return;
      setBusy(true);
      setOpen(false);
      try {
        const { task, routed } = await mutations.handOver.mutateAsync({
          text: request,
          ...(botId ? { botId } : {}),
        });
        await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
        toast.success(HAND_OVER_TOAST[routed](task.bot?.name ?? "a bot"), {
          description: task.title,
          action: { label: "Open", onClick: () => navigate(`/tasks/${task.id}`) },
        });
      } catch (error) {
        toast.error(errorMessage(error, "Failed to hand this over"));
      } finally {
        setBusy(false);
      }
    },
    [busy, mutations.handOver, navigate, queryClient, setOpen],
  );

  const runAddTodo = useCallback(
    async (parsed: QuickTask) => {
      if (!parsed.title || busy) return;
      setBusy(true);
      setOpen(false);
      try {
        const task = await mutations.create.mutateAsync({
          title: parsed.title,
          ...(parsed.priority ? { priority: parsed.priority } : {}),
          ...(parsed.due ? { dueAt: parsed.due.toISOString() } : {}),
        });
        await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
        toast.success("To-do added", {
          description: task.title,
          action: { label: "Open", onClick: () => navigate(`/tasks/${task.id}`) },
        });
      } catch (error) {
        toast.error(errorMessage(error, "Failed to add the to-do"));
      } finally {
        setBusy(false);
      }
    },
    [busy, mutations.create, navigate, queryClient, setOpen],
  );

  const { baseItems, groupOf, destructive, needsYouValues, tabs } = useMemo(() => {
    const baseItems: CommandMenuItemData[] = [];
    const groupOf = new Map<string, string>();
    const destructive = new Set<string>();
    const needsYouValues = new Set<string>();
    const tabs: CommandMenuTab[] = [{ value: ALL_TAB, label: "All" }];
    for (const group of groups) {
      const groupKey = group.id ?? group.heading;
      tabs.push({ value: groupKey, label: group.heading });
      for (const entry of group.items) {
        const value = `${groupKey}::${entry.id ?? entry.label}`;
        groupOf.set(value, groupKey);
        if (groupKey === "needs-you") needsYouValues.add(value);
        baseItems.push({
          value,
          label: entry.label,
          action: entry.action,
          description: entry.description,
          icon: entry.icon,
          shortcut: entry.shortcut,
          keywords: [group.heading, ...(entry.keywords ?? [])],
          group: group.heading,
          onSelect: () => {
            entry.onSelect();
            setOpen(false);
          },
        });
        if (entry.variant === "destructive") destructive.add(value);
      }
    }
    return { baseItems, groupOf, destructive, needsYouValues, tabs };
  }, [groups, setOpen]);

  const quickItems = useMemo<CommandMenuItemData[]>(() => {
    if (restricted || !trimmed || !parsedTodo?.title || handOverDraft !== null || tab !== ALL_TAB) {
      return [];
    }
    return [
      {
        value: QUICK_HAND_OVER,
        label: `Hand over "${trimmed}"`,
        action: "Hand over",
        icon: Sparkles,
        group: "Quick actions",
        disabled: busy,
        onSelect: () => {
          void runHandOver(trimmed);
        },
      },
      ...(bots.length > 0
        ? [
            {
              value: QUICK_PICK_BOT,
              label: "Hand over to a specific bot…",
              action: "Choose bot",
              description: "Pick which bot takes this",
              icon: Users,
              group: "Quick actions",
              disabled: busy,
              onSelect: () => {
                setHandOverDraft(trimmed);
                setQuery("");
              },
            },
          ]
        : []),
      {
        value: QUICK_ADD_TODO,
        label: `Add to-do "${parsedTodo.title}"`,
        action: "Add to-do",
        icon: CheckSquare,
        group: "Quick actions",
        disabled: busy,
        onSelect: () => {
          void runAddTodo(parsedTodo);
        },
      },
    ];
  }, [
    restricted,
    trimmed,
    parsedTodo,
    handOverDraft,
    tab,
    busy,
    bots.length,
    runHandOver,
    runAddTodo,
  ]);

  const botPickerItems = useMemo<CommandMenuItemData[]>(() => {
    if (handOverDraft === null) return [];
    const auto: CommandMenuItemData = {
      value: "pick-bot::auto",
      label: "Auto",
      description: "Pick the best bot automatically",
      action: "Hand over",
      icon: Sparkles,
      keywords: ["auto", "best", "match"],
      group: "Hand over to",
      disabled: busy,
      onSelect: () => {
        void runHandOver(handOverDraft);
      },
    };
    const picks = defaultFirst(bots).map((bot): CommandMenuItemData => ({
      value: `pick-bot::${bot.id}`,
      label: bot.name,
      ...(bot.isDefault ? { description: DEFAULT_BOT_HINT } : {}),
      action: `Hand over to ${bot.name}`,
      icon: bot.isDefault ? Star : Bot,
      keywords: [bot.name, ...(bot.isDefault ? ["default"] : [])],
      group: "Hand over to",
      disabled: busy,
      onSelect: () => {
        void runHandOver(handOverDraft, bot.id);
      },
    }));
    if (!bots.some((bot) => bot.isDefault)) return [auto, ...picks];
    const [chosen, ...rest] = picks;
    return chosen ? [chosen, auto, ...rest] : [auto];
  }, [handOverDraft, bots, busy, runHandOver]);

  const visibleItems = useMemo(() => {
    if (handOverDraft !== null) return botPickerItems;
    const filteredByTab =
      tab === ALL_TAB ? baseItems : baseItems.filter((item) => groupOf.get(item.value) === tab);
    return quickItems.length > 0 ? [...filteredByTab, ...quickItems] : filteredByTab;
  }, [handOverDraft, botPickerItems, tab, baseItems, groupOf, quickItems]);

  const filterItem = useCallback(
    (item: CommandMenuItemData, q: string) =>
      item.value.startsWith(QUICK_PREFIX) || defaultCommandMenuFilter(item, q),
    [],
  );

  const exitBotPicker = useCallback(() => {
    if (handOverDraft === null) return;
    setQuery(handOverDraft);
    setHandOverDraft(null);
  }, [handOverDraft]);

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (handOverDraft === null) return;
    if (event.key === "Backspace" && query === "") {
      event.preventDefault();
      exitBotPicker();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      exitBotPicker();
    }
  };

  const duePreview = parsedTodo?.due ? formatDue(parsedTodo.due.toISOString()) : null;
  const priorityPreview = parsedTodo?.priority ? PRIORITY_STYLE[parsedTodo.priority] : null;

  return (
    <CommandMenuDialog
      open={open}
      onOpenChange={setOpen}
      shortcut="mod+k"
      title="Command palette"
      description="Search pages, bots, tasks, or run a quick action."
    >
      <CommandMenu
        items={visibleItems}
        query={query}
        onQueryChange={setQuery}
        filter={filterItem}
        closeOnSelect={false}
      >
        {handOverDraft !== null && (
          <div className="border-border flex items-center gap-2 border-b px-3 py-2 text-xs">
            <button
              type="button"
              onClick={exitBotPicker}
              aria-label="Back to search"
              className="text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-6 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="size-3.5" />
            </button>
            <span className="text-muted-foreground shrink-0">Hand over:</span>
            <span className="text-foreground min-w-0 flex-1 truncate font-medium">
              {handOverDraft}
            </span>
          </div>
        )}
        <CommandMenuInput
          placeholder={handOverDraft !== null ? "Filter bots…" : "Type a command or search…"}
          onKeyDown={handleInputKeyDown}
        />
        {handOverDraft === null && tabs.length > 2 && (
          <CommandMenuTabs tabs={tabs} value={tab} onValueChange={setTab} />
        )}
        <CommandMenuList
          renderItem={(item) => {
            if (item.value === QUICK_HAND_OVER) {
              return (
                <CommandMenuItem value={item.value} className="h-9 rounded-md text-sm">
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="text-foreground truncate font-medium">Hand over</span>
                    <span className="text-muted-foreground min-w-0 flex-1 truncate">{trimmed}</span>
                    <PreviewPill className="bg-primary/10 text-primary">
                      Auto
                      <ArrowUpRight className="size-3" />
                    </PreviewPill>
                  </span>
                </CommandMenuItem>
              );
            }
            if (item.value === QUICK_ADD_TODO && parsedTodo) {
              return (
                <CommandMenuItem value={item.value} className="h-9 rounded-md text-sm">
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <span className="text-foreground truncate font-medium">Add to-do</span>
                    <span className="text-muted-foreground min-w-0 flex-1 truncate">
                      {parsedTodo.title}
                    </span>
                    {duePreview && (
                      <PreviewPill className="bg-muted text-foreground">
                        <Calendar className="size-3 shrink-0" />
                        {duePreview}
                      </PreviewPill>
                    )}
                    {priorityPreview && (
                      <PreviewPill className={priorityPreview.className}>
                        {priorityPreview.label}
                      </PreviewPill>
                    )}
                  </span>
                </CommandMenuItem>
              );
            }
            return (
              <CommandMenuItem
                value={item.value}
                className={cn(
                  "h-8 rounded-md text-sm",
                  destructive.has(item.value) && "text-destructive",
                  needsYouValues.has(item.value) && "[&_svg]:text-warning",
                )}
              />
            );
          }}
        >
          <CommandMenuEmpty>No results found.</CommandMenuEmpty>
        </CommandMenuList>
        <CommandMenuFooter />
      </CommandMenu>
    </CommandMenuDialog>
  );
}
