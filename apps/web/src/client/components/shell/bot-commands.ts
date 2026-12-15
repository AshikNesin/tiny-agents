import {
  Bot,
  Brain,
  CalendarPlus,
  Cpu,
  KeyRound,
  Moon,
  Pin,
  PinOff,
  Plug,
  Settings2,
  Sparkles,
  Star,
  Sun,
} from "lucide-react";
import type { CommandGroupEntry, CommandItemEntry } from "@groot/shell/components/CommandPalette";
import type { BotListEntry } from "../../../shared/api/bots";
import { SCHEDULED_PATH } from "../../../shared/routines-schedule";
import { NEW_PARAM } from "../../lib/open-from-url";
import { useBotsStore } from "../../store/bots";
import { useUiStore } from "../../store/ui";

export function botChatGroup(
  bots: readonly BotListEntry[],
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (bots.length === 0) return [];
  return [
    {
      heading: "Bots",
      items: bots.map((bot) => ({
        id: bot.id,
        label: bot.name,
        description: "Chat",
        action: `Chat with ${bot.name}`,
        keywords: ["chat", "talk"],
        icon: Bot,
        onSelect: () => navigate(`/chats/${bot.id}`),
      })),
    },
  ];
}

export function botActionGroup(
  bots: readonly BotListEntry[],
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (bots.length === 0) return [];
  const { togglePin, setDefault } = useBotsStore.getState();
  const { openEditBot } = useUiStore.getState();
  return [
    {
      id: "bot-actions",
      heading: "Bot actions",
      items: bots.flatMap((bot): CommandItemEntry[] => [
        ...(bot.isDefault
          ? []
          : [
              {
                id: `default-${bot.id}`,
                label: `Make ${bot.name} default`,
                icon: Star,
                keywords: ["default bot", "star"],
                onSelect: () => void setDefault(bot.id, true),
              },
            ]),
        {
          id: `pin-${bot.id}`,
          label: `${bot.pinnedAt ? "Unpin" : "Pin"} ${bot.name}`,
          icon: bot.pinnedAt ? PinOff : Pin,
          keywords: ["sidebar"],
          onSelect: () => void togglePin(bot.id),
        },
        {
          id: `settings-${bot.id}`,
          label: `${bot.name} settings`,
          icon: Settings2,
          keywords: ["edit", "prompt", "tools", "autonomy", "configure"],
          onSelect: () => void openEditBot(bot.id),
        },
        {
          id: `model-${bot.id}`,
          label: `Change ${bot.name}'s model`,
          icon: Cpu,
          keywords: ["model", "llm"],
          onSelect: () => void openEditBot(bot.id),
        },
        {
          id: `memory-${bot.id}`,
          label: `${bot.name}'s memory`,
          icon: Brain,
          keywords: ["remember", "memory"],
          onSelect: () => navigate(`/memory?bot=${encodeURIComponent(bot.id)}`),
        },
      ]),
    },
  ];
}

export function createCommands(navigate: (to: string) => void): CommandItemEntry[] {
  const fresh = (path: string) => `${path}${path.includes("?") ? "&" : "?"}${NEW_PARAM}=1`;
  return [
    {
      label: "New schedule",
      icon: CalendarPlus,
      keywords: ["routine", "cron", "recurring", "every"],
      onSelect: () => navigate(fresh(SCHEDULED_PATH)),
    },
    {
      label: "New API key",
      icon: KeyRound,
      keywords: ["vault", "secret", "token", "credential"],
      onSelect: () => navigate("/vault/new/api_key"),
    },
    {
      label: "Add connection",
      icon: Plug,
      keywords: ["mcp", "server", "integration"],
      onSelect: () => navigate(fresh("/connections")),
    },
    {
      label: "New skill",
      icon: Sparkles,
      keywords: ["instructions", "playbook"],
      onSelect: () => navigate(fresh("/skills")),
    },
  ];
}

export function themeSwitchCommand(
  resolvedTheme: "light" | "dark",
  setTheme: (theme: "light" | "dark") => void,
): CommandItemEntry {
  const next = resolvedTheme === "dark" ? "light" : "dark";
  return {
    id: "switch-theme",
    label: `Switch to ${next} mode`,
    icon: next === "dark" ? Moon : Sun,
    keywords: ["theme", "dark", "light", "appearance"],
    onSelect: () => setTheme(next),
  };
}
