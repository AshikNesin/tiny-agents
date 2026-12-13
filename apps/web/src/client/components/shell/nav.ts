import type { LucideIcon } from "lucide-react";
import {
  Activity,
  Brain,
  CalendarClock,
  Code2,
  Globe,
  KeyRound,
  Layers,
  House,
  Monitor,
  Plug,
  Sparkles,
  SquareTerminal,
} from "lucide-react";
import { isGuestPage } from "../../../shared/guest-access";
import type { FeatureName, Features } from "../../../shared/api/options";

export interface AppNavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  feature?: FeatureName;
}

const CODE_NAV: AppNavItem = { label: "Code", icon: Code2, to: "/code" };

export const PRIMARY_NAV: AppNavItem[] = [
  { label: "Home", icon: House, to: "/tasks" },
  { label: "Artifacts", icon: Layers, to: "/artifacts" },
];

export const TOOL_NAV: AppNavItem[] = [
  { label: "Terminal", icon: SquareTerminal, to: "/terminal", feature: "sandbox" },
  { label: "Computer", icon: Monitor, to: "/computer", feature: "computer" },
  { label: "Browser", icon: Globe, to: "/browser", feature: "browser" },
];

export const SECONDARY_NAV: AppNavItem[] = [
  { label: "Routines", icon: CalendarClock, to: "/routines" },
  { label: "Skills", icon: Sparkles, to: "/skills" },
  { label: "Memory", icon: Brain, to: "/memory" },
  { label: "Traces", icon: Activity, to: "/traces" },
  { label: "Connections", icon: Plug, to: "/connections" },
  { label: "Vault", icon: KeyRound, to: "/vault" },
];

export const APP_NAV: AppNavItem[] = [CODE_NAV, ...PRIMARY_NAV, ...TOOL_NAV, ...SECONDARY_NAV];

export function featureNav(
  items: readonly AppNavItem[],
  features: Features | undefined,
): AppNavItem[] {
  return items.filter((item) => !item.feature || features?.[item.feature] === true);
}

export function guestNav(items: readonly AppNavItem[]): AppNavItem[] {
  return items.filter((item) => isGuestPage(item.to));
}
