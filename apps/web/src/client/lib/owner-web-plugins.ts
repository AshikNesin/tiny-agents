import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { defineWebPlugin, type WebPlugin } from "@tiny-agents/plugin/web";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import {
  ownerPluginEndpoints,
  PAGE_DOOR_GLOBAL,
  type OwnerPluginPage,
  type PageDoorModule,
} from "../../shared/api/owner-plugins";
import { fillPath } from "../../shared/api/endpoint";
import { ownerPluginsApi } from "./owner-plugins-api";
import {
  BotSections,
  ComposerActions,
  MessageActions,
  Nav,
  Pages,
  SettingsSections,
  ToolCards,
} from "./web-slots";

const LOAD_TIMEOUT_MS = 4_000;

const DOOR: Readonly<Record<PageDoorModule, unknown>> = {
  react: React,
  "react/jsx-runtime": jsxRuntime,
  "@tiny-agents/app": {
    defineWebPlugin,
    Nav,
    Pages,
    SettingsSections,
    ToolCards,
    ComposerActions,
    MessageActions,
    BotSections,
    PageLayout,
  },
};

export type ImportPage = (url: string) => Promise<unknown>;

const importPage: ImportPage = (url) => import(/* @vite-ignore */ url);

function pageUrl(page: OwnerPluginPage): string {
  return `/api/v1${fillPath(ownerPluginEndpoints.pageScript.path, { id: page.id })}?v=${page.hash}`;
}

function timeout<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Timed out")), LOAD_TIMEOUT_MS);
    work.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

export async function loadOwnerWebPlugins(
  list: () => Promise<OwnerPluginPage[]> = () => ownerPluginsApi.pages(),
  load: ImportPage = importPage,
): Promise<WebPlugin[]> {
  Object.assign(globalThis, { [PAGE_DOOR_GLOBAL]: DOOR });
  let pages: OwnerPluginPage[];
  try {
    pages = await timeout(list());
  } catch {
    return [];
  }
  const loaded: WebPlugin[] = [];
  for (const page of pages) {
    try {
      const plugin = ((await timeout(load(pageUrl(page)))) as { default?: WebPlugin }).default;
      if (plugin?.id !== page.id) {
        throw new Error(`web.tsx must default-export defineWebPlugin({ id: "${page.id}" }).`);
      }
      loaded.push(plugin);
    } catch (error) {
      console.error(`The page half of the plugin "${page.id}" did not load.`, error);
    }
  }
  return loaded;
}
