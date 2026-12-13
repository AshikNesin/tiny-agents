import { useEffect, useMemo, useRef } from "react";
import { Link, matchPath, useLocation, useNavigate } from "react-router-dom";
import {
  Code2,
  LogOut,
  MessageSquareHeart,
  Search,
  Settings as SettingsIcon,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { cn } from "@groot/ui/lib/utils";
import { useAuthStore } from "@groot/shell/store/auth";
import { toast } from "sonner";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { chatBots, useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";
import { useCodeAvailable } from "../../store/code";
import { PRIMARY_NAV, SECONDARY_NAV, featureNav, guestNav } from "./nav";
import { useFeatureFlags } from "../../queries/options";
import { useViewer, viewerRole } from "../../queries/viewer";
import { BotRail, BotsSection } from "./BotsSection";
import { BrandMark } from "./BrandMark";
import { ProjectsSection } from "./ProjectsSection";
import { useTaskInbox } from "../../queries/tasks";
import { openFeedback } from "../../lib/feedback";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/media-query";

const SIDEBAR_ROW =
  "flex h-9 w-full items-center gap-2 rounded-xl px-1.5 text-left text-sm outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring [&>svg]:text-muted-foreground [&>svg]:size-4 [&>svg]:shrink-0";

function NavRow({
  icon: Icon,
  label,
  rail,
  active,
  count = 0,
  ...rest
}: {
  icon: LucideIcon;
  label: string;
  rail: boolean;
  active?: boolean;
  count?: number;
} & ({ to: string; onClick?: () => void } | { onClick: () => void; to?: undefined })) {
  const className = cn(
    SIDEBAR_ROW,
    rail && "md:size-9 md:justify-center md:px-0",
    active ? "bg-sidebar-accent" : "hover:bg-sidebar-accent",
  );
  const content = (
    <>
      <Icon className="text-muted-foreground size-4 shrink-0" />
      <span className={cn("truncate", rail && "md:hidden")}>{label}</span>
      {count > 0 && (
        <span
          aria-label={`${count} need you`}
          className={cn(
            "bg-warning/15 text-warning ml-auto rounded-full px-1.5 text-xs font-medium tabular-nums",
            rail && "md:hidden",
          )}
        >
          {count}
        </span>
      )}
    </>
  );
  if (rest.to !== undefined) {
    return (
      <Link
        to={rest.to}
        onClick={rest.onClick}
        title={rail ? label : undefined}
        aria-label={label}
        aria-current={active ? "page" : undefined}
        className={className}
      >
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={rest.onClick}
      title={rail ? label : undefined}
      aria-label={label}
      className={className}
    >
      {content}
    </button>
  );
}

export function AppSidebar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const allBots = useBotsStore((s) => s.bots);
  const owner = viewerRole(useViewer()) === "owner";
  const bots = useMemo(() => chatBots(allBots, owner), [allBots, owner]);
  const collapsed = useUiStore((s) => s.collapsed);
  const mobileOpen = useUiStore((s) => s.mobileOpen);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const toggleCommandPalette = useCommandPaletteStore((s) => s.toggle);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const restricted = !owner;
  const features = useFeatureFlags();
  const primaryNav = featureNav(restricted ? guestNav(PRIMARY_NAV) : PRIMARY_NAV, features);
  const { needsYou } = useTaskInbox(owner);
  const topNav = primaryNav.filter((item) => item.to === "/tasks");
  const toolNav = primaryNav.filter((item) => item.to !== "/tasks");
  const secondaryNav = restricted ? [] : SECONDARY_NAV;

  const feedbackRequested = useRef(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "b") return;
      event.preventDefault();
      useUiStore.getState().toggleSidebar("chat");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const codeAvailable = useCodeAvailable();
  const codePath = useUiStore((s) => s.lastPath.code);
  const showCode = codeAvailable && !restricted;
  const tools = [
    ...(showCode ? [{ label: "Code", icon: Code2, to: codePath, root: "/code" }] : []),
    ...toolNav.map((item) => ({ ...item, root: item.to })),
    { label: "Settings", icon: SettingsIcon, to: "/settings", root: "/settings" },
  ];
  const inMenuPage = [...SECONDARY_NAV.map((item) => item.to), "/settings"].some(isActive);
  const activeBotId = matchPath("/chats/:botId", pathname)?.params.botId ?? null;
  const rail = collapsed;
  const closeDrawer = () => setMobileOpen(false);
  const accountName = user?.name?.trim() || user?.email?.toLowerCase() || "Account";
  const initial = (user?.name?.[0] ?? user?.email?.[0] ?? "?").toUpperCase();

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={closeDrawer}
          aria-hidden
        />
      )}
      <aside
        aria-label="Sidebar"
        inert={!desktop && !mobileOpen}
        className={cn(
          "group/sidebar sidebar-surface text-sidebar-foreground border-sidebar-border fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r-[0.5px] transition-transform duration-200 ease-out",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          "md:static md:z-auto md:translate-x-0 md:transition-none",
          rail ? "md:w-16" : "md:w-68",
        )}
      >
        <div
          className={cn(
            "flex h-14 shrink-0 items-center gap-1 px-3",
            rail && "md:h-auto md:flex-col-reverse md:gap-2 md:py-3",
          )}
        >
          <Link
            to="/"
            onClick={closeDrawer}
            aria-label="tiny-agents"
            className={cn(
              "text-foreground hover:bg-sidebar-accent mr-auto flex size-8 items-center justify-center rounded-xl",
              rail && "md:hidden",
            )}
          >
            <BrandMark className="size-5" />
          </Link>
        </div>

        <nav
          aria-label="Primary"
          className={cn("space-y-0.5 px-2.5 pb-2", rail && "md:flex md:flex-col md:items-center")}
        >
          <NavRow
            icon={Search}
            label="Search"
            rail={rail}
            onClick={() => {
              closeDrawer();
              toggleCommandPalette();
            }}
          />
          {(rail ? primaryNav : topNav).map((item) => (
            <NavRow
              key={item.to}
              icon={item.icon}
              label={item.label}
              rail={rail}
              to={item.to}
              active={isActive(item.to)}
              count={item.to === "/tasks" ? needsYou : 0}
              onClick={closeDrawer}
            />
          ))}
          {rail && showCode && (
            <NavRow icon={Code2} label="Code" rail={rail} to={codePath} onClick={closeDrawer} />
          )}
        </nav>

        <div className={cn("min-h-0 flex-1 overflow-y-auto pt-3", rail && "md:hidden")}>
          {!restricted && codeAvailable && (
            <ProjectsSection bots={allBots} onNavigate={closeDrawer} />
          )}
          <BotsSection bots={bots} activeId={activeBotId} onNavigate={closeDrawer} />
        </div>
        {rail && (
          <div className="hidden min-h-0 flex-1 overflow-y-auto md:block">
            <BotRail bots={bots} activeId={activeBotId} />
          </div>
        )}

        <div
          className={cn(
            "flex shrink-0 items-center justify-between gap-1 px-3 py-2.5",
            rail && "md:justify-center",
          )}
        >
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label="Account and navigation"
                  title={accountName}
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-xl outline-none focus-visible:ring-1 focus-visible:ring-sidebar-ring",
                    inMenuPage ? "bg-sidebar-accent" : "hover:bg-sidebar-accent",
                  )}
                />
              }
            >
              <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold">
                {initial}
              </span>
              <span className="sr-only">{accountName}</span>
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
              <DropdownMenuItem
                onSelect={() => {
                  void logout();
                  toast.success("Signed out", { description: "You have been logged out safely." });
                  navigate("/login");
                }}
              >
                <LogOut className="size-4" /> Log out
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {[...secondaryNav, { label: "Settings", icon: SettingsIcon, to: "/settings" }].map(
                (item) => (
                  <DropdownMenuItem
                    key={item.to}
                    onSelect={() => {
                      closeDrawer();
                      navigate(item.to);
                    }}
                    aria-current={isActive(item.to) ? "page" : undefined}
                    className={cn(isActive(item.to) && "bg-accent")}
                  >
                    <item.icon className="size-4" /> {item.label}
                  </DropdownMenuItem>
                ),
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  closeDrawer();
                  feedbackRequested.current = true;
                }}
              >
                <MessageSquareHeart className="size-4" /> Send feedback
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {tools.map((item) => (
            <Link
              key={item.root}
              to={item.to}
              onClick={closeDrawer}
              aria-label={item.label}
              title={item.label}
              aria-current={isActive(item.root) ? "page" : undefined}
              className={cn(
                "text-muted-foreground hover:text-foreground focus-visible:ring-sidebar-ring flex size-9 items-center justify-center rounded-xl outline-none focus-visible:ring-1",
                isActive(item.root)
                  ? "bg-sidebar-accent text-foreground"
                  : "hover:bg-sidebar-accent",
                rail && "md:hidden",
              )}
            >
              <item.icon className="size-[18px]" />
            </Link>
          ))}
        </div>
      </aside>
    </>
  );
}
