import type { ComponentType, RefObject } from "react";
import { slot } from "@tiny-agents/plugin/web";
import type { Bot } from "../../shared/api/bots";
import type { ChatToolCall } from "./chat-types";
import type { AppNavItem } from "../components/shell/nav";
import type { SettingsSectionId, SettingsSectionInfo } from "../pages/settings/sections";

export type NavGroup = "primary" | "tools" | "library";

export interface PluginNavItem extends AppNavItem {
  group: NavGroup;
}

export interface PluginPage {
  paths: readonly string[];
  page: ComponentType;
}

export interface PluginSettingsSection extends SettingsSectionInfo {
  card: ComponentType;
  before?: SettingsSectionId;
}

export interface PluginToolCard {
  tool: string;
  card: ComponentType<{ call: ChatToolCall }>;
}

type PluginIcon = ComponentType<{ className?: string }>;

export interface PluginComposerAction {
  label: string;
  icon: PluginIcon;
  run(composer: { botId: string; text: string; setText(text: string): void }): void;
}

export interface ComposerControlProps {
  textarea: RefObject<HTMLTextAreaElement | null>;
  setText(text: string): void;
  disabled: boolean;
  hold(held: boolean): void;
}

export interface PluginComposerControl {
  card: ComponentType<ComposerControlProps>;
}

export interface PluginMessageAction {
  label: string;
  icon: PluginIcon;
  run(message: { text: string }): void;
}

export interface PluginBotSection {
  title: string;
  card: ComponentType<{ botId: string }>;
}

export interface PluginSettingsCard {
  section: SettingsSectionId;
  card: ComponentType;
  browserPlace?: string;
}

export interface PluginShellBar {
  card: ComponentType;
}

export interface ChatHeaderActionProps {
  bot: Bot;
  guest: boolean;
}

export interface PluginChatHeaderAction {
  card: ComponentType<ChatHeaderActionProps>;
}

export const Nav = slot<PluginNavItem>("shell.nav");

const cardKeys = new WeakMap<object, string>();
let nextCardKey = 1;

export function slotCardKey(card: object): string {
  const known = cardKeys.get(card);
  if (known) return known;
  const key = `slot-card-${nextCardKey++}`;
  cardKeys.set(card, key);
  return key;
}
export const Pages = slot<PluginPage>("shell.pages");
export const ShellBars = slot<PluginShellBar>("shell.bar");
export const SettingsSections = slot<PluginSettingsSection>("shell.settings");
export const SettingsCards = slot<PluginSettingsCard>("shell.settings-card");
export const ChatHeaderActions = slot<PluginChatHeaderAction>("chat.header-action");
export const ToolCards = slot<PluginToolCard>("chat.tool-card");
export const ComposerActions = slot<PluginComposerAction>("chat.composer-action");
export const ComposerControls = slot<PluginComposerControl>("chat.composer-control");
export const MessageActions = slot<PluginMessageAction>("chat.message-action");
export const BotSections = slot<PluginBotSection>("bot.section");
