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

function latestPerAddress(items: readonly AppNavItem[]): AppNavItem[] {
  const latest = new Map(items.map((item) => [item.to, item]));
  return items.flatMap((item) => {
    const kept = latest.get(item.to);
    latest.delete(item.to);
    return kept ? [kept] : [];
  });
}

export function primaryNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return latestPerAddress([HOME_NAV, ...given("primary", list)]);
}

export function toolNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return latestPerAddress([TERMINAL_NAV, ...given("tools", list)]);
}

export function libraryNav(list?: readonly WebPlugin[]): AppNavItem[] {
  const links = latestPerAddress([VAULT_NAV, ...given("library", list)]);
  return [
    ...links.filter((item) => item.to !== VAULT_NAV.to),
    ...links.filter((item) => item.to === VAULT_NAV.to),
  ];
}

export function appNav(list?: readonly WebPlugin[]): AppNavItem[] {
  return [...primaryNav(list), ...toolNav(list), ...libraryNav(list)];
}

export function featureNav(
  items: readonly AppNavItem[],
  features: Partial<Features> | undefined,
): AppNavItem[] {
  return items.filter((item) => !item.feature || features?.[item.feature] === true);
}

export function guestNav(items: readonly AppNavItem[]): AppNavItem[] {
  return items.filter((item) => isGuestPage(item.to));
}
