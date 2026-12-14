import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useUiStore } from "../../store/ui";
import { useCodeStore } from "../../store/code";
import { useViewer, viewerRole } from "../../queries/viewer";
import { settingsNavFor } from "../../pages/settings/sections";
import { NavRow, SIDEBAR_ROW, SidebarFrame, SidebarLabel } from "./SidebarFrame";

export function SettingsSidebar() {
  const { pathname } = useLocation();
  const restricted = viewerRole(useViewer()) !== "owner";
  const code = useCodeStore((s) => s.harnesses === null || s.harnesses.length > 0);
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const closeDrawer = () => setMobileOpen(false);
  const groups = settingsNavFor(restricted, code);
  return (
    <SidebarFrame label="Settings">
      <div className="flex h-12 shrink-0 items-center px-2">
        <Link to="/" onClick={closeDrawer} className={`${SIDEBAR_ROW} text-muted-foreground`}>
          <ArrowLeft className="size-4 shrink-0" aria-hidden />
          Back
        </Link>
      </div>
      <nav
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
