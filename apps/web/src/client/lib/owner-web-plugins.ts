import type { WebPlugin } from "@tiny-agents/plugin/web";
import {
  ownerPluginEndpoints,
  PAGE_DOOR_GLOBAL,
  type OwnerPluginPage,
} from "../../shared/api/owner-plugins";
import { fillPath } from "../../shared/api/endpoint";
import { PAGE_HOST } from "../plugin-host.gen";
import { checkOwnerWebPlugin } from "./owner-web-plugin-check";
import { ownerPluginsApi } from "./owner-plugins-api";

const LOAD_TIMEOUT_MS = 4_000;

const host: Readonly<Record<string, (() => Promise<unknown>) | undefined>> = PAGE_HOST;

async function hostModules(keys: readonly string[]): Promise<Record<string, unknown>> {
  const loaded = await Promise.all(
    keys.map(async (key) => {
      const load = host[key];
      if (!load) throw new Error(`The app does not offer "${key}" to plugins.`);
      const offered = Object.defineProperty({ ...((await load()) as object) }, "__esModule", {
        value: true,
      });
      return [key, offered] as const;
    }),
  );
  return Object.fromEntries(loaded);
}

function pluginOf(module: unknown, id: string): unknown {
  const exported = (module ?? {}) as Record<string, unknown>;
  return (
    exported.default ??
    Object.values(exported).find((value) => (value as { id?: unknown } | null)?.id === id)
  );
}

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
  Object.assign(globalThis, { [PAGE_DOOR_GLOBAL]: hostModules });
  let pages: OwnerPluginPage[];
  try {
    pages = await timeout(list());
  } catch {
    return [];
  }
  const loaded: WebPlugin[] = [];
  for (const page of pages) {
    try {
      const module = await timeout(load(pageUrl(page)));
      loaded.push(checkOwnerWebPlugin(page.id, pluginOf(module, page.id)));
    } catch (error) {
      console.error(`The page half of the plugin "${page.id}" did not load.`, error);
    }
  }
  return loaded;
}
