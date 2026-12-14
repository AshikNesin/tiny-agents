import { useEffect, useMemo, useRef } from "react";
import { Link, matchPath, useLocation } from "react-router-dom";
import {
  Keyboard,
  LogOut,
  MessageSquareHeart,
  PanelLeft,
  Search,
  Settings as SettingsIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { formatShortcut, useIsMac } from "@groot/ui/hotkeys";
import { useAuthStore } from "@groot/shell/store/auth";
import { isTheme, THEME_OPTIONS, useTheme } from "@groot/shell/lib/theme";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { chatBots, useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import { useCodeAvailable } from "../../store/code";
import { PRIMARY_NAV, TOOL_NAV, featureNav, guestNav } from "./nav";
import { useFeatureFlags } from "../../queries/options";
import { useViewer, viewerRole } from "../../queries/viewer";
import { BotsSection } from "./BotsSection";
import { BrandMark } from "./BrandMark";
import { ProjectsSection } from "./ProjectsSection";
import { useTaskInbox } from "../../queries/tasks";
import { openFeedback } from "../../lib/feedback";
import { useKeyCommands } from "../keys";
import { useSignOut } from "./sign-out";
import { Kbd, NavRow, SIDEBAR_ICON_BUTTON, SIDEBAR_ROW, SidebarFrame } from "./SidebarFrame";

function NeedsYou({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span
      aria-label={`${count} ${count === 1 ? "needs" : "need"} you`}
      className="bg-warning/15 text-warning flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[11px] font-medium tabular-nums"
    >
      {count}
    </span>
  );
}

export function AppSidebar() {
  const { pathname } = useLocation();
  const allBots = useBotsStore((s) => s.bots);
  const owner = viewerRole(useViewer()) === "owner";
  const bots = useMemo(() => chatBots(allBots, owner), [allBots, owner]);
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const toggleCommandPalette = useCommandPaletteStore((s) => s.toggle);
  const user = useAuthStore((s) => s.user);
  const signOut = useSignOut();
  const openShortcuts = useKeyCommands((s) => s.setHelp);
  const { theme, setTheme } = useTheme();
  const mac = useIsMac();
  const features = useFeatureFlags();
  const nav = featureNav(
    owner ? [...PRIMARY_NAV, ...TOOL_NAV] : guestNav([...PRIMARY_NAV, ...TOOL_NAV]),
    features,
  );
  const { needsYou } = useTaskInbox(owner);
  const setNeedsYou = useUiStore((s) => s.setNeedsYou);
  useEffect(() => setNeedsYou(needsYou), [needsYou, setNeedsYou]);
  const codeAvailable = useCodeAvailable();

  const feedbackRequested = useRef(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "b") return;
      event.preventDefault();
      useUiStore.getState().toggleSidebar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const activeBotId = matchPath("/chats/:botId", pathname)?.params.botId ?? null;
  const closeDrawer = () => setMobileOpen(false);
  const accountName = user?.name?.trim() || user?.email?.toLowerCase() || "Account";
  const initial = (user?.name?.[0] ?? user?.email?.[0] ?? "?").toUpperCase();

  return (
    <SidebarFrame label="Sidebar">
      <div className="flex h-12 shrink-0 items-center gap-1 pr-2 pl-3">
        <Link
          to="/"
          onClick={closeDrawer}
          aria-label="tiny-agents"
          className="focus-visible:ring-sidebar-ring mr-auto flex h-7 items-center gap-2 rounded-md pr-1.5 text-sm font-medium outline-none focus-visible:ring-1"
        >
          <BrandMark className="size-4" />
          tiny-agents
        </Link>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Hide sidebar"
          title={`Hide sidebar (${formatShortcut("mod+b", mac).join(mac ? "" : " ")})`}
          className={`${SIDEBAR_ICON_BUTTON} max-md:hidden`}
        >
          <PanelLeft className="size-4" />
        </button>
      </div>

      <nav aria-label="Primary" className="space-y-px px-2 pb-3">
        <NavRow
          icon={Search}
          label="Search"
          trail={<Kbd>{formatShortcut("mod+k", mac).join(mac ? "" : " ")}</Kbd>}
          onClick={() => {
            closeDrawer();
            toggleCommandPalette();
          }}
        />
        {nav.map((item) => (
          <NavRow
            key={item.to}
            icon={item.icon}
            label={item.label}
            to={item.to}
            active={isActive(item.to)}
            trail={item.to === "/tasks" ? <NeedsYou count={needsYou} /> : undefined}
            onClick={closeDrawer}
          />
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <BotsSection bots={bots} activeId={activeBotId} onNavigate={closeDrawer} />
        {owner && codeAvailable && <ProjectsSection bots={allBots} onNavigate={closeDrawer} />}
      </div>

      <div className="flex shrink-0 items-center gap-1 p-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label="Account"
                title={accountName}
                className={`${SIDEBAR_ROW} min-w-0 flex-1`}
              />
            }
          >
            <span className="bg-sidebar-accent text-muted-foreground flex size-4.5 shrink-0 items-center justify-center rounded-full text-[10px] font-medium">
              {initial}
            </span>
            <span className="min-w-0 flex-1 truncate">{accountName}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="top"
            className="w-56"
            finalFocus={() => {
              if (!feedbackRequested.current) return true;
              feedbackRequested.current = false;
              openFeedback();
              return false;
            }}
          >
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => {
                if (isTheme(value)) setTheme(value);
              }}
            >
              {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <Icon className="size-4" /> {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                closeDrawer();
                feedbackRequested.current = true;
              }}
            >
              <MessageSquareHeart className="size-4" /> Send feedback
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                closeDrawer();
                openShortcuts(true);
              }}
            >
              <Keyboard className="size-4" /> Keyboard shortcuts
              <span className="ml-auto">
                <Kbd>{formatShortcut("mod+/", mac).join(mac ? "" : " ")}</Kbd>
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={signOut}>
              <LogOut className="size-4" /> Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Link
          to="/settings"
          onClick={closeDrawer}
          aria-label="Settings"
          title="Settings"
          className={SIDEBAR_ICON_BUTTON}
        >
          <SettingsIcon className="size-4" />
        </Link>
      </div>
    </SidebarFrame>
  );
}
