import type { ComponentType } from "react";
import { slot } from "@tiny-agents/plugin/web";
import type { AppNavItem } from "../components/shell/nav";

export interface PluginPage {
  paths: readonly string[];
  page: ComponentType;
}

export const LibraryNav = slot<AppNavItem>("shell.library-nav");
export const Pages = slot<PluginPage>("shell.pages");
