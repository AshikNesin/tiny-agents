import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { useAuthStore } from "@groot/shell/store/auth";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import {
  CommandPaletteTrigger,
  CommandPaletteDialog,
  type CommandGroupEntry,
} from "./CommandPalette";
import { AccountMenu } from "./AccountMenu.internal";
import { SidebarNav } from "./SidebarNav";
import { Button } from "@groot/ui/button";
import { useHotkey } from "@groot/ui/hotkeys";
import { cn } from "@groot/ui/lib/utils";
import { isNavActive, useShellConfig } from "@groot/shell/lib/shell-config";
import { useSignOut } from "@groot/shell/hooks/useSignOut";
import { PanelLeftClose, PanelLeft } from "lucide-react";

const SIDEBAR_COLLAPSED_KEY = "groot.sidebar.collapsed";

export interface LayoutProps {
  header?: ReactNode;
  chrome?: boolean;
  commandGroups?: CommandGroupEntry[];
  commandBuiltIns?: boolean;
  padded?: boolean;
  mainClassName?: string;
  className?: string;
}

export function Layout({
  header,
  chrome = true,
  commandGroups,
  commandBuiltIns,
  padded = true,
  mainClassName,
  className,
}: LayoutProps) {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const location = useLocation();
  const { brand, nav } = useShellConfig();
  const signOut = useSignOut();
  const setPaletteOpen = useCommandPaletteStore((state) => state.setOpen);
  const openingPalette = useRef(false);

  const useDefaultSidebar = chrome && header == null;

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
  });

  const handleCollapsedChange = (next: boolean) => {
    setCollapsed(next);
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
  };

  const menuNav = nav.filter((item) => !item.primary);

  const fullPage = nav.some((item) => item.fullPage && isNavActive(location.pathname, item.to));
  const showSidebar = useDefaultSidebar && !fullPage;

  const userMenuFooter = (
    <AccountMenu
      user={user}
      collapsed={collapsed}
      menuNav={menuNav}
      openingPalette={openingPalette}
      onSignOut={signOut}
      onOpenPalette={() => setPaletteOpen(true)}
      onNavigate={(to) => void navigate(to)}
    />
  );
  return (
    <div className={cn("min-h-dvh bg-background text-foreground", className)}>
      <CommandPaletteDialog groups={commandGroups} builtIns={commandBuiltIns} />
      {nav.map((item) =>
        item.shortcut ? <NavShortcut key={item.to} shortcut={item.shortcut} to={item.to} /> : null,
      )}

      {fullPage || !chrome
        ? null
        : (header ?? (
            <SidebarNav
              items={nav.filter((item) => item.primary)}
              brand={brand}
              pathname={location.pathname}
              open={sidebarOpen}
              onOpenChange={setSidebarOpen}
              collapsed={collapsed}
              onCollapsedChange={handleCollapsedChange}
              footer={userMenuFooter}
            />
          ))}

      <div
        className={cn(
          "transition-[padding] duration-300 ease-in-out",
          showSidebar && (collapsed ? "lg:pl-16" : "lg:pl-56"),
        )}
      >
        {showSidebar && (
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-background px-4 lg:hidden">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen((o) => !o)}
              aria-label="Toggle sidebar"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeft className="size-4" />
              )}
            </Button>
            <Link to={brand.to} className="text-sm font-semibold">
              {brand.label}
            </Link>
            <div className="ml-auto">
              <CommandPaletteTrigger />
            </div>
          </header>
        )}

        <main
          className={cn(
            "w-full",
            showSidebar && "min-h-[calc(100dvh-3.5rem)]",
            padded && !fullPage && "px-4 pb-10 pt-6 sm:px-6 lg:px-8",
            mainClassName,
          )}
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function NavShortcut({ shortcut, to }: { shortcut: string; to: string }) {
  const navigate = useNavigate();
  useHotkey(shortcut, () => void navigate(to));
  return null;
}
