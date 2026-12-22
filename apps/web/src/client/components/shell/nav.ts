import type { LucideIcon } from "lucide-react";
import { Globe, KeyRound, Layers, House, Monitor, SquareTerminal } from "lucide-react";
import { isGuestPage } from "../../../shared/guest-access";
import type { FeatureName, Features } from "../../../shared/api/options";
import type { WebPlugin } from "@tiny-agents/plugin/web";
import { LibraryNav } from "../../lib/web-slots";
import { webGifts } from "../../plugins";

export interface AppNavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  feature?: FeatureName;
  keywords?: string[];
}

export const PRIMARY_NAV: AppNavItem[] = [
  { label: "Home", icon: House, to: "/tasks" },
  { label: "Artifacts", icon: Layers, to: "/artifacts" },
];

export const TOOL_NAV: AppNavItem[] = [
  { label: "Terminal", icon: SquareTerminal, to: "/terminal", feature: "sandbox" },
  { label: "Computer", icon: Monitor, to: "/computer", feature: "computer" },
  { label: "Browser", icon: Globe, to: "/browser", feature: "browser" },
];

const VAULT_NAV: AppNavItem = {
  label: "Vault",
  icon: KeyRound,
  to: "/vault",
  keywords: ["api key", "secret", "password", "login", "credential", "token"],
};

export function libraryNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return [...webGifts(LibraryNav, list), VAULT_NAV];
}

export const LIBRARY_NAV: AppNavItem[] = libraryNav();

export const APP_NAV: AppNavItem[] = [...PRIMARY_NAV, ...TOOL_NAV, ...LIBRARY_NAV];

export function featureNav(
  items: readonly AppNavItem[],
  features: Partial<Features> | undefined,
): AppNavItem[] {
  return items.filter((item) => !item.feature || features?.[item.feature] === true);
}

export function guestNav(items: readonly AppNavItem[]): AppNavItem[] {
  return items.filter((item) => isGuestPage(item.to));
}
