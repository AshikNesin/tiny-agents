import { useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useHotkey } from "@groot/ui/hotkeys";
import { ArrowLeft } from "lucide-react";
import { useUiStore } from "../../store/ui";
import { useViewer, viewerRole } from "../../queries/viewer";
import { settingsNavFor } from "../../pages/settings/sections";
import { NavRow, SIDEBAR_ROW, SidebarFrame, SidebarLabel } from "./SidebarFrame";
import { cn } from "@groot/ui/lib/utils";

const OPEN_POPUP = '[role="menu"], [role="listbox"]';

const STEP: Record<string, 1 | -1 | "first" | "last"> = {
  ArrowDown: 1,
  ArrowUp: -1,
  Home: "first",
  End: "last",
};

export function SettingsSidebar() {
  const { pathname } = useLocation();
  const restricted = viewerRole(useViewer()) !== "owner";
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const closeDrawer = () => setMobileOpen(false);
  const groups = settingsNavFor(restricted);
  const back = useUiStore((s) => s.settingsReturn);
  const navigate = useNavigate();
  const nav = useRef<HTMLElement>(null);
  useHotkey("escape", () => {
    if (document.querySelector(OPEN_POPUP)) return;
    navigate(back);
  });
  useEffect(() => {
    const focused = document.activeElement;
    if (focused && focused !== document.body && !nav.current?.contains(focused)) return;
    const links = nav.current;
    const target =
      links?.querySelector<HTMLElement>('a[aria-current="page"]') ??
      links?.querySelector<HTMLElement>("a[href]");
    target?.focus({ preventScroll: true });
  }, [pathname, restricted]);
  useEffect(() => {
    const list = nav.current;
    if (!list) return;
    const step = (event: KeyboardEvent) => {
      const by = STEP[event.key];
      if (by === undefined) return;
      const links = [...list.querySelectorAll<HTMLAnchorElement>("a[href]")];
      event.preventDefault();
      const at = links.indexOf(document.activeElement as HTMLAnchorElement);
      const next =
        by === "first"
          ? links[0]
          : by === "last"
            ? links[links.length - 1]
            : links[Math.min(Math.max(at + by, 0), links.length - 1)];
      if (!next) return;
      next.focus();
      navigate(new URL(next.href).pathname, { replace: true });
    };
    list.addEventListener("keydown", step);
    return () => list.removeEventListener("keydown", step);
  }, [navigate]);
  return (
    <SidebarFrame label="Settings">
      <div className="flex h-12 shrink-0 items-center px-2">
        <Link to={back} onClick={closeDrawer} className={cn(SIDEBAR_ROW, "text-muted-foreground")}>
          <ArrowLeft className="size-4 shrink-0" aria-hidden />
          Back
        </Link>
      </div>
      <nav
        ref={nav}
        aria-label="Settings sections"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 pb-4"
      >
        {groups.map((group) => (
          <div key={group.label}>
            <SidebarLabel>{group.label}</SidebarLabel>
            <ul className="space-y-px">
              {group.items.map((item) => (
                <li key={item.to}>
                  <NavRow
                    icon={item.icon}
                    label={item.label}
                    to={item.to}
                    active={pathname === item.to || pathname.startsWith(`${item.to}/`)}
                    onClick={closeDrawer}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </SidebarFrame>
  );
}
