import { endpoint, page } from "./endpoint";

export type OwnerPluginStatus = "running" | "changed" | "waiting" | "failed";

export interface OwnerPluginFile {
  path: string;
  text: string;
}

export interface OwnerPlugin {
  id: string;
  status: OwnerPluginStatus;
  hash: string;
  runningHash: string | null;
  error: string | null;
  server: boolean;
  page: boolean;
  builtIn: boolean;
  files: OwnerPluginFile[];
  tools: string[];
  approved: OwnerPluginFile[] | null;
  undoable: boolean;
}

export interface OwnerPlugins {
  folder: string;
  plugins: OwnerPlugin[];
}

export interface OwnerPluginPage {
  id: string;
  hash: string;
}

export interface ApproveOwnerPluginBody {
  hash: string;
}

export const PAGE_DOOR_GLOBAL = "__tinyAgents";
export const PAGE_DOOR_APP = "@tiny-agents/app";
export const PAGE_DOOR_APP_EXPORTS = [
  "defineWebPlugin",
  "Nav",
  "Pages",
  "ShellBars",
  "SettingsSections",
  "SettingsCards",
  "ChatHeaderActions",
  "ToolCards",
  "ComposerActions",
  "ComposerControls",
  "MessageActions",
  "BotSections",
  "PageLayout",
] as const;

export const OWNER_PLUGIN_SERVER_FILE = "plugin.ts";
export const OWNER_PLUGIN_PAGE_FILE = "web.tsx";

export const ownerPluginEndpoints = {
  list: endpoint<OwnerPlugins>()("get", "/owner-plugins"),
  pages: endpoint<OwnerPluginPage[]>()("get", "/owner-plugins/pages"),
  approve: endpoint<OwnerPlugins, ApproveOwnerPluginBody>()("post", "/owner-plugins/:id/approve"),
  switchOff: endpoint<OwnerPlugins>()("delete", "/owner-plugins/:id/approval"),
  undo: endpoint<OwnerPlugins>()("post", "/owner-plugins/:id/undo"),
  remove: endpoint<OwnerPlugins>()("delete", "/owner-plugins/:id"),
  pageScript: page("/owner-plugins/:id/page.js"),
};
