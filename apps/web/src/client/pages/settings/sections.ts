import type { LucideIcon } from "lucide-react";
import type { SettingsSection } from "@groot/shell/pages/settings/Settings";
import { LIBRARY_NAV } from "../../components/shell/nav";
import {
  Activity,
  AppWindow,
  Bandage,
  Bell,
  Cpu,
  Globe,
  Server,
  SquareCode,
  Terminal,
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

const OWNER_SECTIONS = defineSections([
  {
    id: "account",
    label: "Account",
    group: "You",
    icon: UserRound,
    description: "Your name, how the app looks, time zone, passkeys and sign out.",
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
      "time zone",
      "clock",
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
    id: "sandbox",
    label: "Sandbox",
    group: "Bots",
    icon: Terminal,
    description: "Where bots run commands, use files and open a desktop.",
    keywords: [
      "sandbox",
      "computer",
      "desktop",
      "terminal",
      "ssh",
      "host",
      "vm",
      "instabox",
      "exedev",
      "exe.dev",
      "microvm",
      "local",
      "coding",
      "egress",
      "allowlist",
      "opt in",
    ],
  },
  {
    id: "features",
    label: "Features",
    group: "System",
    icon: ToggleRight,
    description: "Turn on web search and voice input.",
    keywords: ["web search", "tinyfish", "voice", "microphone", "dictation", "opt in"],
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
    id: "t3code",
    label: "T3 Code",
    group: "System",
    icon: SquareCode,
    description: "Where coding work is handed: your T3 Code server and its orchestrator thread.",
    keywords: ["t3", "code", "orchestrator", "token", "sign in"],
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
    id: "self-heal",
    label: "Self-heal",
    group: "System",
    icon: Bandage,
    description: "Errors the app found in its own logs, and the fixes it asked for.",
    keywords: ["errors", "bugs", "failures", "fix", "repair", "incidents", "crash", "logs"],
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

export type SettingsSectionId = (typeof OWNER_SECTIONS)[number]["id"];

const GUEST_SECTION_IDS = new Set<SettingsSectionId>(["account"]);
const OWNER_ACCOUNT_KEYWORDS = new Set(["time zone", "clock"]);

export function settingsSectionsFor(
  guest: boolean,
): Array<SettingsSectionInfo & { id: SettingsSectionId }> {
  if (!guest) return OWNER_SECTIONS;
  return OWNER_SECTIONS.filter((s) => GUEST_SECTION_IDS.has(s.id)).map((s) =>
    s.keywords ? { ...s, keywords: s.keywords.filter((k) => !OWNER_ACCOUNT_KEYWORDS.has(k)) } : s,
  );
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
