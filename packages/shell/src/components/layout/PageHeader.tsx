import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, PanelLeft } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { useShellConfig } from "../../lib/shell-config";

export type PageBack = { label: string } & ({ to: string } | { onClick: () => void });

interface PageHeaderProps {
  title?: ReactNode;
  back?: PageBack;
  children?: ReactNode;
  actions?: ReactNode;
  phoneOnly?: boolean;
  sticky?: boolean;
}

export function PageHeader({
  title,
  back,
  children,
  actions,
  phoneOnly = false,
  sticky = false,
}: PageHeaderProps) {
  const { navButton, openNav } = useShellConfig();
  const nav =
    navButton ??
    (openNav ? (
      <Button
        variant="ghost"
        size="icon-sm"
        className="-ml-1 shrink-0 md:hidden md:in-data-[sidebar=collapsed]:inline-flex"
        onClick={openNav}
        aria-label="Open menu"
      >
        <PanelLeft className="size-4" />
      </Button>
    ) : null);
  return (
    <header
      className={cn(
        "@container border-border bg-background flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4",
        sticky && "sticky top-0 z-20",
        phoneOnly &&
          "md:h-0 md:overflow-hidden md:border-b-0 md:in-data-[sidebar=collapsed]:h-12 md:in-data-[sidebar=collapsed]:border-b",
      )}
    >
      {back ? <BackButton back={back} /> : nav}
      {title !== undefined && (
        <h1
          className={cn(
            "min-w-0 text-sm font-medium",
            typeof title === "string" ? "truncate" : "flex items-center gap-2",
          )}
        >
          {title}
        </h1>
      )}
      {title === undefined ? (
        <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      ) : (
        children
      )}
      {actions && <div className="ml-auto flex shrink-0 items-center gap-0.5">{actions}</div>}
    </header>
  );
}

function BackButton({ back }: { back: PageBack }) {
  const shared = {
    variant: "ghost" as const,
    size: "icon-sm" as const,
    className: "-ml-1 shrink-0",
    "aria-label": back.label,
    title: back.label,
  };
  return "to" in back ? (
    <Button {...shared} render={<Link to={back.to} />}>
      <ArrowLeft />
    </Button>
  ) : (
    <Button {...shared} onClick={back.onClick}>
      <ArrowLeft />
    </Button>
  );
}
