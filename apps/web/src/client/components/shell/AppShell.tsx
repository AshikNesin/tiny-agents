import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { matchPath, Outlet, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import {
  CalendarClock,
  Keyboard,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sun,
} from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import { useTheme } from "@groot/shell/lib/theme";
import { ShellProvider, useShellConfig } from "@groot/shell/lib/shell-config";
import { NavButton } from "./NavButton";
import { useHotkey } from "@groot/ui/hotkeys";
import { cn } from "@groot/ui/lib/utils";
import { useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import { NEW_BOT_KEYS, ShortcutsDialog, useKeyCommands } from "../keys";
import { useSignOut } from "./sign-out";
import type { Bot as BotRow } from "../../../shared/api/bots";
import { BotDialog } from "../BotDialog";
import { AppSidebar } from "./AppSidebar";
import { CommandPalette } from "./CommandPalette";
import { SettingsSidebar } from "./SettingsSidebar";
import { PageSkeleton } from "./PageSkeleton";
import { isSettingsPath } from "../../pages/settings/sections";
import { appNav, featureNav, guestNav } from "./nav";
import { useFeatureFlags } from "../../queries/options";
import { settingsCommandGroup } from "./settings-commands";
import { useLiveChatCommandGroup } from "./live-chat-commands";
import { pastChatGroup } from "../../../core-plugins/past-chats/web/public";
import { useSearchCommandGroups } from "./search-commands";
import { usePastChatsByBot } from "../../queries/bots";
import { useTaskInbox } from "../../../core-plugins/tasks/web/public";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { sidebarCommand } from "./sidebar-command";
import { botActionGroup, botChatGroup, createCommands, themeSwitchCommand } from "./bot-commands";
import { useViewer, viewerRole } from "../../queries/viewer";
import { BADGED_FAVICON, documentTitle, waitingCount } from "../../lib/attention";
import { syncThemeColor } from "../../lib/pwa";
import {
  HistoryEntryContext,
  offsetKeeper,
  useScrollMemory,
  type HistoryEntry,
} from "../../lib/scroll-memory";
import { SCHEDULED_PATH } from "../../../shared/app-links";
import { useSlot } from "../../lib/use-owner-web-plugins";
import { ShellBars, slotCardKey } from "../../lib/web-slots";

function useHistoryEntry(): HistoryEntry {
  const { key } = useLocation();
  const type = useNavigationType();
  const [entry, setEntry] = useState<HistoryEntry>({ key, back: type === "POP", from: null });
  if (entry.key !== key) {
    setEntry(
      type === "REPLACE"
        ? { key, back: entry.back, from: entry.key }
        : { key, back: type === "POP", from: null },
    );
  }
  return entry;
}

export function AppShell() {
  const entry = useHistoryEntry();
  return (
    <HistoryEntryContext.Provider value={entry}>
      <Shell />
    </HistoryEntryContext.Provider>
  );
}

function usePageScroll() {
  const scroller = useRef<HTMLDivElement>(null);
  const { key } = useLocation();
  const pushed = useNavigationType() === "PUSH";
  useLayoutEffect(() => {
    if (pushed && scroller.current) scroller.current.scrollTop = 0;
  }, [key, pushed]);
  useScrollMemory(scroller, "page", offsetKeeper);
  return scroller;
}

function Shell() {
  const location = useLocation();
  const { pathname } = location;
  const scroller = usePageScroll();
  const navigate = useNavigate();
  const loadBots = useBotsStore((s) => s.loadBots);
  const loadModels = useBotsStore((s) => s.loadModels);
  const connectActivity = useBotsStore((s) => s.connectActivity);
  const disconnectActivity = useBotsStore((s) => s.disconnectActivity);
  const bots = useBotsStore((s) => s.bots);
  const models = useBotsStore((s) => s.models);
  const defaultModel = useBotsStore((s) => s.defaultModel);
  const openCreateBot = useUiStore((s) => s.openCreateBot);
  const botDialogOpen = useUiStore((s) => s.botDialogOpen);
  const setBotDialogOpen = useUiStore((s) => s.setBotDialogOpen);
  const editingBot = useUiStore((s) => s.editingBot);
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const signOut = useSignOut();
  const openShortcuts = useKeyCommands((s) => s.setHelp);
  const { theme, resolvedTheme, setTheme } = useTheme();

  const keyCommands = useKeyCommands((s) => s.commands);
  const features = useFeatureFlags();

  const restricted = viewerRole(useViewer()) !== "owner";
  const shellConfig = { ...useShellConfig(), navButton: <NavButton /> };
  const { needsYou } = useTaskInbox(!restricted);
  const setNeedsYou = useUiStore((s) => s.setNeedsYou);
  useEffect(() => setNeedsYou(needsYou), [needsYou, setNeedsYou]);
  const paletteOpen = useCommandPaletteStore((s) => s.open);
  const searchable = useMemo(() => (restricted ? [] : bots), [bots, restricted]);
  const pastChats = usePastChatsByBot(searchable, paletteOpen);
  const search = useSearchCommandGroups(paletteOpen && !restricted, navigate, bots);
  const openBotId = matchPath("/chats/:botId", pathname)?.params.botId;
  const liveChat = useLiveChatCommandGroup(
    restricted ? undefined : bots.find((bot) => bot.id === openBotId),
    navigate,
  );
  useHotkey("mod+,", () => navigate("/settings"));
  useHotkey(NEW_BOT_KEYS, () => openCreateBot(), { enabled: !restricted });
  useEffect(() => {
    void loadBots({ join: true });
    void loadModels({ join: true });
    connectActivity();
    return () => disconnectActivity();
  }, [loadBots, loadModels, connectActivity, disconnectActivity]);

  useEffect(() => {
    document.title = documentTitle(pathname, bots);
  }, [pathname, bots]);
  useEffect(() => () => void (document.title = "tiny-agents"), []);
  const waiting = waitingCount(bots);
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) return;
    icon.href = waiting > 0 ? BADGED_FAVICON : "/favicon.svg";
    return () => void (icon.href = "/favicon.svg");
  }, [waiting]);

  useEffect(() => {
    syncThemeColor(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => setMobileOpen(false), [pathname, setMobileOpen]);
  const setSettingsReturn = useUiStore((s) => s.setSettingsReturn);
  useEffect(() => {
    if (!isSettingsPath(pathname)) setSettingsReturn(pathname + location.search);
  }, [pathname, location.search, setSettingsReturn]);

  const commandGroups = useMemo<CommandGroupEntry[]>(() => {
    const botGroup = botChatGroup(bots, navigate);
    const chatActions: CommandGroupEntry[] =
      keyCommands.length > 0
        ? [
            {
              heading: "Chat actions",
              items: keyCommands
                .filter((command) => command.enabled !== false && command.keys !== ":")
                .map((command) => ({
                  id: `chat-command-${command.id}`,
                  label: command.label,
                  icon: MessageSquare,
                  shortcut: command.keys,
                  onSelect: command.run,
                })),
            },
          ]
        : [];
    const navItems = featureNav(restricted ? guestNav(appNav()) : appNav(), features);
    return [
      ...search.needsYou,
      {
        heading: "Actions",
        items: [
          sidebarCommand(),
          {
            label: "Keyboard shortcuts",
            icon: Keyboard,
            shortcut: "mod+/",
            onSelect: () => openShortcuts(true),
          },
          ...(restricted
            ? []
            : [
                {
                  label: "New bot",
                  icon: Plus,
                  shortcut: NEW_BOT_KEYS,
                  onSelect: openCreateBot,
                },
                ...createCommands(navigate),
              ]),
          themeSwitchCommand(resolvedTheme, setTheme),
        ],
      },
      ...chatActions,
      ...botGroup,
      ...(restricted ? [] : botActionGroup(bots, navigate)),
      ...liveChat,
      ...search.rest,
      ...pastChatGroup(searchable, pastChats, navigate),
      {
        heading: "Navigation",
        items: [
          { label: "Chats", icon: MessageSquare, onSelect: () => navigate("/chats") },
          ...navItems.map((item) => ({
            label: item.label,
            icon: item.icon,
            ...(item.keywords ? { keywords: item.keywords } : {}),
            onSelect: () => navigate(item.to),
          })),
          ...(restricted
            ? []
            : [
                {
                  label: "Scheduled",
                  icon: CalendarClock,
                  onSelect: () => navigate(SCHEDULED_PATH),
                },
              ]),
          { label: "Settings", icon: Settings, onSelect: () => navigate("/settings") },
        ],
      },
      settingsCommandGroup(restricted, navigate),
      {
        heading: "Theme",
        items: [
          {
            label: theme === "light" ? "Light ✓" : "Light",
            icon: Sun,
            onSelect: () => setTheme("light"),
          },
          {
            label: theme === "dark" ? "Dark ✓" : "Dark",
            icon: Moon,
            onSelect: () => setTheme("dark"),
          },
          {
            label: theme === "system" ? "System ✓" : "System",
            icon: Monitor,
            onSelect: () => setTheme("system"),
          },
        ],
      },
      {
        heading: "Account",
        items: [
          {
            label: "Log out",
            icon: LogOut,
            variant: "destructive",
            onSelect: signOut,
          },
        ],
      },
    ];
  }, [
    bots,
    navigate,
    openCreateBot,
    theme,
    resolvedTheme,
    setTheme,
    signOut,
    openShortcuts,
    keyCommands,
    features,
    restricted,
    searchable,
    pastChats,
    search,
    liveChat,
  ]);

  const onSaved = (bot: BotRow) => {
    useBotsStore.getState().adoptBot(bot);
    if (!editingBot) navigate(`/chats/${bot.id}`);
  };

  const fullHeight =
    pathname === "/artifacts" ||
    matchPath("/tasks/:id", pathname) !== null ||
    pathname === "/chats" ||
    pathname.startsWith("/chats/");
  const inSettings = isSettingsPath(pathname);
  const collapsed = useUiStore((s) => s.collapsed);
  const shellBars = useSlot(ShellBars);

  return (
    <ShellProvider config={shellConfig}>
      <div
        data-sidebar={collapsed ? "collapsed" : "open"}
        className="bg-background md:sidebar-surface flex h-dvh overflow-hidden pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] md:py-2 md:pr-2 md:data-[sidebar=collapsed]:pl-2"
      >
        <a
          href="#main"
          className="bg-background text-foreground focus-visible:ring-ring sr-only z-60 rounded-lg px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus-visible:ring-2"
        >
          Skip to content
        </a>
        {inSettings ? <SettingsSidebar /> : <AppSidebar />}
        <div
          ref={scroller}
          className="bg-background md:border-border h-full min-w-0 flex-1 overflow-y-auto md:rounded-xl md:border"
        >
          <div className={cn("text-foreground flex min-h-full flex-col", fullHeight && "h-full")}>
            <CommandPalette groups={commandGroups} bots={bots} restricted={restricted} />
            <div className="sticky top-0 z-30 shrink-0">
              {shellBars.map(({ card: Bar }) => (
                <Suspense key={slotCardKey(Bar)} fallback={null}>
                  <Bar />
                </Suspense>
              ))}
            </div>
            <main
              id="main"
              tabIndex={-1}
              className={cn("w-full flex-1 outline-none", fullHeight && "min-h-0 overflow-hidden")}
            >
              <Suspense fallback={<PageSkeleton />}>
                <Outlet />
              </Suspense>
            </main>
          </div>
        </div>
        <ShortcutsDialog />
        <BotDialog
          open={botDialogOpen}
          onOpenChange={setBotDialogOpen}
          models={models}
          defaultModelId={defaultModel}
          bot={editingBot}
          onSaved={onSaved}
        />
      </div>
    </ShellProvider>
  );
}
