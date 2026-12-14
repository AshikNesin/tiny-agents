import type { LucideIcon } from "lucide-react";
import type { SettingsSection } from "@groot/shell/pages/settings/Settings";
import { LIBRARY_NAV } from "../../components/shell/nav";
import {
  Archive,
  Bell,
  Cpu,
  Download,
  FileJson,
  FolderGit2,
  Plug,
  GitBranch,
  Palette,
  ShieldCheck,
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
    description: "Your profile and sign-in identity.",
    keywords: ["profile", "user", "me"],
  },
  {
    id: "appearance",
    label: "Appearance",
    group: "You",
    icon: Palette,
    description: "Customize how the app looks.",
    keywords: ["theme", "dark", "light", "system", "color", "mode"],
  },
  {
    id: "security",
    label: "Security",
    group: "You",
    icon: ShieldCheck,
    description: "Passkeys for passwordless sign-in.",
    keywords: [
      "passkey",
      "webauthn",
      "face id",
      "touch id",
      "security key",
      "biometric",
      "sign in",
      "login",
    ],
  },
  {
    id: "mcp",
    label: "MCP",
    group: "System",
    icon: Plug,
    description: "Let other assistants use this app's tools over the Model Context Protocol.",
    keywords: [
      "model context protocol",
      "api key",
      "oauth",
      "assistant",
      "claude",
      "grok",
      "chatgpt",
    ],
  },
  {
    id: "models",
    label: "Models",
    group: "Bots",
    icon: Cpu,
    description: "Provider accounts, their models and the default models.",
    keywords: ["anthropic", "openai", "gemini", "claude", "gateway", "api key", "provider"],
    wide: true,
  },
  {
    id: "features",
    label: "Features",
    group: "System",
    icon: ToggleRight,
    description: "Turn on the sandbox, browser, computer, web search and voice input.",
    keywords: [
      "sandbox",
      "browser",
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
    id: "notifications",
    label: "Notifications",
    group: "You",
    icon: Bell,
    description: "Push notifications for waiting bots and schedule results.",
    keywords: ["push", "pushover", "phone", "android", "quiet hours", "digest"],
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
    id: "configuration",
    label: "Configuration",
    group: "System",
    icon: FileJson,
    description: "App-wide settings, shared by every user.",
    keywords: ["app settings", "json", "config", "key", "value", "feature flags"],
    wide: true,
  },
  {
    id: "backup",
    label: "Backup",
    group: "System",
    icon: Archive,
    description: "Download everything this server keeps as one zip.",
    keywords: ["backup", "export", "restore", "download", "data", "zip"],
  },
  {
    id: "updates",
    label: "Updates",
    group: "System",
    icon: Download,
    description: "Update a local install from git and restart it.",
    keywords: ["update", "upgrade", "version", "restart", "release", "git", "pnpm local"],
  },
]);

const CODE_SECTIONS = defineSections([
  {
    id: "projects",
    label: "Projects",
    group: "Code",
    icon: FolderGit2,
    description:
      "A project is a GitHub repository checked out on the sandbox. Each thread started in it gets its own worktree and branch, and can publish a pull request.",
    keywords: ["repository", "repo", "worktree", "branch", "instructions", "scripts", "auto-fix"],
  },
  {
    id: "github",
    label: "GitHub",
    group: "Code",
    icon: GitBranch,
    description: "How code runs reach GitHub: gh on the sandbox, a token, or a GitHub App.",
    keywords: ["token", "gh", "app", "webhook", "credential"],
  },
]);

export type CodeSettingsSectionId = (typeof CODE_SECTIONS)[number]["id"];
export type SettingsSectionId = (typeof OWNER_SECTIONS)[number]["id"] | CodeSettingsSectionId;

const GUEST_SECTION_IDS = new Set<SettingsSectionId>(["appearance", "security"]);

export function settingsSectionsFor(
  guest: boolean,
  code: boolean,
): Array<SettingsSectionInfo & { id: SettingsSectionId }> {
  if (guest) return OWNER_SECTIONS.filter((s) => GUEST_SECTION_IDS.has(s.id));
  return code ? [...OWNER_SECTIONS, ...CODE_SECTIONS] : OWNER_SECTIONS;
}

export interface SettingsNavGroup {
  label: string;
  items: Array<{ to: string; label: string; icon: LucideIcon }>;
}

const GROUP_ORDER = ["You", "Bots", "System", "Code"];

export function settingsNavFor(guest: boolean, code: boolean): SettingsNavGroup[] {
  const groups = new Map<string, SettingsNavGroup["items"]>();
  const add = (group: string, item: SettingsNavGroup["items"][number]) =>
    groups.set(group, [...(groups.get(group) ?? []), item]);
  for (const section of settingsSectionsFor(guest, code)) {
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
