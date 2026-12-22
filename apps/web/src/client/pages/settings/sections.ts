import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import type { WebPlugin } from "@tiny-agents/plugin/web";
import { SettingsSections } from "../../lib/web-slots";
import { webGifts } from "../../plugins";
import type { SettingsSection } from "@groot/shell/pages/settings/Settings";
import { LIBRARY_NAV } from "../../components/shell/nav";
import {
  Activity,
  AppWindow,
  Bell,
  Cpu,
  Globe,
  Server,
  ToggleRight,
  UserRound,
  Users,
} from "lucide-react";

export type SettingsSectionInfo = Omit<SettingsSection, "element" | "items">;

function defineSections<const Id extends string>(
  sections: Array<SettingsSectionInfo & { id: Id }>,
) {
  return sections;
}

const CORE_SECTIONS = defineSections([
  {
    id: "account",
    label: "Account",
    group: "You",
    icon: UserRound,
    description: "Your name, how the app looks, passkeys and sign out.",
    keywords: [
      "profile",
      "user",
      "me",
      "theme",
      "dark",
      "light",
      "appearance",
      "color",
      "mode",
      "passkey",
      "security",
      "webauthn",
      "face id",
      "touch id",
      "biometric",
      "sign out",
      "log out",
    ],
  },
  {
    id: "notifications",
    label: "Notifications",
    group: "You",
    icon: Bell,
    description: "Push notifications for waiting bots and schedule results.",
    keywords: ["push", "pushover", "phone", "android", "quiet hours", "digest"],
  },
  {
    id: "models",
    label: "Models",
    group: "Bots",
    icon: Cpu,
    description: "Provider accounts, their models and the default models.",
    keywords: ["anthropic", "openai", "gemini", "claude", "gateway", "api key", "provider"],
  },
  {
    id: "people",
    label: "People",
    group: "Bots",
    icon: Users,
    description: "Guests who can use the shared bots.",
    keywords: ["guests", "sharing", "invite"],
  },
  {
    id: "browser",
    label: "Browser",
    group: "Bots",
    icon: Globe,
    description: "Where bots browse, your own Chrome and the logins you copied.",
    keywords: [
      "my chrome",
      "own chrome",
      "extension",
      "logins",
      "laptop",
      "pair",
      "cdp",
      "headless",
      "web",
      "language",
      "time zone",
      "opt in",
    ],
  },
  {
    id: "features",
    label: "Features",
    group: "System",
    icon: ToggleRight,
    description: "Turn on the sandbox, computer, web search and voice input.",
    keywords: [
      "sandbox",
      "computer",
      "desktop",
      "web search",
      "tinyfish",
      "voice",
      "microphone",
      "dictation",
      "ssh",
      "host",
      "time zone",
      "opt in",
    ],
  },
  {
    id: "mcp",
    label: "Use from other apps",
    group: "System",
    icon: AppWindow,
    description: "Let other assistants use this app's tools over the Model Context Protocol.",
    keywords: [
      "mcp",
      "model context protocol",
      "api key",
      "oauth",
      "assistant",
      "claude",
      "grok",
      "chatgpt",
      "cli",
      "command line",
      "terminal",
    ],
  },
  {
    id: "observability",
    label: "Observability",
    group: "System",
    icon: Activity,
    description: "Send the server's logs to an OpenTelemetry collector.",
    keywords: [
      "otel",
      "otlp",
      "opentelemetry",
      "logs",
      "logging",
      "export",
      "collector",
      "grafana",
      "honeycomb",
      "datadog",
      "telemetry",
    ],
  },
  {
    id: "server",
    label: "Server",
    group: "System",
    icon: Server,
    description: "Back up everything, update a local install, and app-wide configuration.",
    keywords: [
      "backup",
      "export",
      "restore",
      "download",
      "zip",
      "update",
      "upgrade",
      "version",
      "restart",
      "release",
      "git",
      "configuration",
      "app settings",
      "json",
      "config",
      "feature flags",
    ],
  },
]);

const MERGED_SECTIONS: Record<string, SettingsSectionId> = {
  "own-chrome": "browser",
  appearance: "account",
  security: "account",
  backup: "server",
  updates: "server",
  configuration: "server",
};

export function mergedSectionFor(id: string): SettingsSectionId | undefined {
  return MERGED_SECTIONS[id];
}

export type SettingsSectionId = (typeof CORE_SECTIONS)[number]["id"];

export type SettingsSectionEntry = SettingsSectionInfo & { card?: ComponentType };

export function ownerSections(list?: readonly WebPlugin[]): SettingsSectionEntry[] {
  const sections: SettingsSectionEntry[] = [...CORE_SECTIONS];
  for (const { before, ...section } of webGifts(SettingsSections, list)) {
    const at = before ? sections.findIndex((placed) => placed.id === before) : -1;
    sections.splice(at === -1 ? sections.length : at, 0, section);
  }
  return sections;
}

const GUEST_SECTION_IDS = new Set<SettingsSectionId>(["account"]);

export function settingsSectionsFor(guest: boolean): SettingsSectionEntry[] {
  return guest ? CORE_SECTIONS.filter((s) => GUEST_SECTION_IDS.has(s.id)) : ownerSections();
}

export interface SettingsNavGroup {
  label: string;
  items: Array<{ to: string; label: string; icon: LucideIcon }>;
}

const GROUP_ORDER = ["You", "Bots", "System"];

export function settingsNavFor(guest: boolean): SettingsNavGroup[] {
  const groups = new Map<string, SettingsNavGroup["items"]>();
  const add = (group: string, item: SettingsNavGroup["items"][number]) =>
    groups.set(group, [...(groups.get(group) ?? []), item]);
  for (const section of settingsSectionsFor(guest)) {
    if (section.icon) {
      add(section.group, {
        to: `/settings/${section.id}`,
        label: section.label,
        icon: section.icon,
      });
    }
  }
  if (!guest) for (const item of LIBRARY_NAV) add("Bots", item);
  return GROUP_ORDER.flatMap((label) => {
    const items = groups.get(label);
    return items ? [{ label, items }] : [];
  });
}

export function isSettingsPath(pathname: string): boolean {
  return ["/settings", ...LIBRARY_NAV.map((item) => item.to)].some(
    (base) => pathname === base || pathname.startsWith(`${base}/`),
  );
}
