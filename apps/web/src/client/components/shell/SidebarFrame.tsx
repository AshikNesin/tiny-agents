import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import { useBackToClose } from "@groot/ui/use-back-to-close";
import { useUiStore } from "../../store/ui";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/media-query";

export const SIDEBAR_ROW =
  "group/nav flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-ui text-sidebar-foreground/85 outline-none select-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-1 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-foreground";

const SIDEBAR_ICON = "text-muted-foreground size-4 shrink-0";

export const SIDEBAR_ICON_BUTTON =
  "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-sidebar-ring flex size-7 shrink-0 items-center justify-center rounded-lg outline-none focus-visible:ring-1";

export function SidebarFrame({ label, children }: { label: string; children: ReactNode }) {
  const collapsed = useUiStore((s) => s.collapsed);
  const mobileOpen = useUiStore((s) => s.mobileOpen);
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const offscreen = desktop ? collapsed : !mobileOpen;
  useBackToClose(mobileOpen && !desktop, () => setMobileOpen(false));
  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      )}
      <aside
        aria-label={label}
        inert={offscreen}
        className={cn(
          "bg-sidebar text-sidebar-foreground border-sidebar-border fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] shrink-0 flex-col border-r pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] transition-transform duration-200 ease-out",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          "md:static md:z-auto md:w-64 md:translate-x-0 md:border-r-0 md:bg-transparent md:pt-0 md:pl-0 md:transition-none",
          collapsed && "md:hidden",
        )}
      >
        {children}
      </aside>
    </>
  );
}

export function SidebarLabel({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground/80 px-2 pt-1 pb-1 text-xs font-medium select-none">
      {children}
    </p>
  );
}

type NavRowProps = {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  trail?: ReactNode;
} & ({ to: string; onClick?: () => void } | { onClick: () => void; to?: undefined });

export function NavRow({ icon: Icon, label, active, trail, ...rest }: NavRowProps) {
  const content = (
    <>
      <Icon className={SIDEBAR_ICON} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trail}
    </>
  );
  if (rest.to !== undefined) {
    return (
      <Link
        to={rest.to}
        onClick={rest.onClick}
        aria-current={active ? "page" : undefined}
        className={SIDEBAR_ROW}
      >
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={rest.onClick} className={SIDEBAR_ROW}>
      {content}
    </button>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn("text-muted-foreground/80 font-sans text-2xs", className)}>{children}</kbd>
  );
}
