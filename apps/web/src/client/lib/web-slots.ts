import type { ComponentType } from "react";
import { slot } from "@tiny-agents/plugin/web";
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

export const Nav = slot<PluginNavItem>("shell.nav");
export const Pages = slot<PluginPage>("shell.pages");
export const SettingsSections = slot<PluginSettingsSection>("shell.settings");
export const ToolCards = slot<PluginToolCard>("chat.tool-card");
