import { useEffect, useMemo } from "react";
import { matchPath, useLocation, useNavigate } from "react-router-dom";
import {
  Bot,
  CalendarClock,
  Code2,
  Keyboard,
  LogOut,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Settings,
  Sun,
} from "lucide-react";
import { Layout } from "@groot/shell/components/Layout";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import { useTheme } from "@groot/shell/lib/theme";
import { chatBots, useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import { useCodeStore } from "../../store/code";
import { ShortcutsDialog, useKeyCommands } from "../keys";
import { useSignOut } from "./sign-out";
import type { Bot as BotRow } from "../../../shared/api/bots";
import { BotDialog } from "../BotDialog";
import { AppSidebar } from "./AppSidebar";
import { SettingsSidebar } from "./SettingsSidebar";
import { isSettingsPath } from "../../pages/settings/sections";
import { APP_NAV, featureNav, guestNav } from "./nav";
import { useFeatureFlags } from "../../queries/options";
import { settingsCommandGroup } from "./settings-commands";
import { codeThreadGroup } from "./code-thread-commands";
import { pastChatGroup } from "./past-chat-commands";
import { useSearchCommandGroups } from "./search-commands";
import { usePastChatsByBot } from "../../queries/bots";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { sidebarCommand } from "./sidebar-command";
import { SCHEDULED_PATH } from "../../../shared/routines-schedule";
import { useViewer, viewerRole } from "../../queries/viewer";
import { BADGED_FAVICON, documentTitle, waitingCount } from "../../lib/attention";

export function AppShell() {
  const { pathname } = useLocation();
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
  const { theme, setTheme } = useTheme();

  const connectCode = useCodeStore((s) => s.connect);
  const disconnectCode = useCodeStore((s) => s.disconnect);
  const codeThreads = useCodeStore((s) => s.threads);
  const codeCommands = useKeyCommands((s) => s.commands);
  const codeConfigured = useCodeStore((s) => (s.harnesses?.length ?? 0) > 0);
  const features = useFeatureFlags();
  useEffect(() => {
    connectCode();
    return () => disconnectCode();
  }, [connectCode, disconnectCode]);

  const restricted = viewerRole(useViewer()) !== "owner";
  const paletteOpen = useCommandPaletteStore((s) => s.open);
  const searchable = useMemo(() => (restricted ? [] : chatBots(bots, true)), [bots, restricted]);
  const pastChats = usePastChatsByBot(
    useMemo(() => searchable.map((bot) => bot.id), [searchable]),
    paletteOpen,
  );
  const searchGroups = useSearchCommandGroups(paletteOpen && !restricted, navigate);
  useEffect(() => {
    void loadBots();
    void loadModels();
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

  useEffect(() => setMobileOpen(false), [pathname, setMobileOpen]);

  const commandGroups = useMemo<CommandGroupEntry[]>(() => {
    const listed = chatBots(bots, !restricted);
    const botGroup: CommandGroupEntry[] =
      listed.length === 0
        ? []
        : [
            {
              heading: "Bots",
              items: listed.map((bot) => ({
                id: bot.id,
                label: `Chat with ${bot.name}`,
                keywords: [bot.name],
                icon: Bot,
                onSelect: () => navigate(`/chats/${bot.id}`),
              })),
            },
          ];
    const codeGroup = codeThreadGroup(codeThreads, navigate);
    const codeActions: CommandGroupEntry[] =
      codeCommands.length > 0
        ? [
            {
              heading: pathname.startsWith("/code") ? "Code actions" : "Chat actions",
              items: codeCommands
                .filter((command) => command.enabled !== false && command.keys !== ":")
                .map((command) => ({
                  id: `code-command-${command.id}`,
                  label: command.label,
                  icon: Code2,
                  shortcut: command.keys,
                  onSelect: command.run,
                })),
            },
          ]
        : [];
    const navItems = featureNav(restricted ? guestNav(APP_NAV) : APP_NAV, features);
    return [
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
          ...(restricted ? [] : [{ label: "New bot", icon: Plus, onSelect: openCreateBot }]),
        ],
      },
      ...codeActions,
      ...botGroup,
      ...codeGroup,
      ...searchGroups,
      ...pastChatGroup(searchable, pastChats, navigate),
      {
        heading: "Navigation",
        items: [
          { label: "Chats", icon: MessageSquare, onSelect: () => navigate("/chats") },
          ...navItems.map((item) => ({
            label: item.label,
            icon: item.icon,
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
      settingsCommandGroup(restricted, codeConfigured, navigate),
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
    setTheme,
    signOut,
    openShortcuts,
    codeThreads,
    codeCommands,
    codeConfigured,
    features,
    restricted,
    pathname,
    searchable,
    pastChats,
    searchGroups,
  ]);

  const onSaved = (bot: BotRow) => {
    useBotsStore.getState().adoptBot(bot);
    if (!editingBot) navigate(`/chats/${bot.id}`);
  };

  const onDeleted = (bot: BotRow) => {
    useBotsStore.getState().forgetBot(bot.id);
    if (matchPath("/chats/:botId", pathname)?.params.botId === bot.id) {
      navigate("/chats", { replace: true });
    }
  };

  const inChats =
    matchPath("/tasks/:id", pathname) !== null ||
    pathname === "/chats" ||
    pathname.startsWith("/chats/") ||
    pathname.startsWith("/code/") ||
    pathname.startsWith("/reviews/");
  const inSettings = isSettingsPath(pathname);
  const collapsed = useUiStore((s) => s.collapsed);

  return (
    <div
      data-sidebar={collapsed ? "collapsed" : "open"}
      className="bg-background flex h-dvh overflow-hidden"
    >
      {inSettings ? <SettingsSidebar /> : <AppSidebar />}
      <div className="h-dvh min-w-0 flex-1 overflow-y-auto">
        <Layout
          chrome={false}
          commandGroups={commandGroups}
          commandBuiltIns={false}
          padded={false}
          className="bg-background"
          mainClassName={inChats ? "h-dvh overflow-hidden" : "min-h-dvh"}
        />
      </div>
      <ShortcutsDialog />
      <BotDialog
        open={botDialogOpen}
        onOpenChange={setBotDialogOpen}
        models={models}
        defaultModelId={defaultModel}
        bot={editingBot}
        onSaved={onSaved}
        onDeleted={onDeleted}
      />
    </div>
  );
}
