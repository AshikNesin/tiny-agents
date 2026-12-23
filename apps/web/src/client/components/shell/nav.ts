import type { LucideIcon } from "lucide-react";
import { KeyRound, House, SquareTerminal } from "lucide-react";
import { isGuestPage } from "../../../shared/guest-access";
import type { FeatureName, Features } from "../../../shared/api/options";
import type { WebPlugin } from "@tiny-agents/plugin/web";
import { Nav, type NavGroup } from "../../lib/web-slots";
import { webGifts } from "../../plugins";

export interface AppNavItem {
  label: string;
  icon: LucideIcon;
  to: string;
  feature?: FeatureName;
  keywords?: string[];
}

const HOME_NAV: AppNavItem = { label: "Home", icon: House, to: "/tasks" };

const TERMINAL_NAV: AppNavItem = {
  label: "Terminal",
  icon: SquareTerminal,
  to: "/terminal",
  feature: "sandbox",
};

const VAULT_NAV: AppNavItem = {
  label: "Vault",
  icon: KeyRound,
  to: "/vault",
  keywords: ["api key", "secret", "password", "login", "credential", "token"],
};

function given(group: NavGroup, list?: readonly WebPlugin[]): AppNavItem[] {
  return webGifts(Nav, list)
    .filter((item) => item.group === group)
    .map(({ group: _group, ...item }) => item);
}

export function primaryNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return [HOME_NAV, ...given("primary", list)];
}

export function toolNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return [TERMINAL_NAV, ...given("tools", list)];
}

export function libraryNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return [...given("library", list), VAULT_NAV];
}

export const PRIMARY_NAV: AppNavItem[] = primaryNav();
export const TOOL_NAV: AppNavItem[] = toolNav();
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
