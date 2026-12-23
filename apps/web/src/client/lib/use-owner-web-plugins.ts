import { useRef, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import type { WebPlugin } from "@tiny-agents/plugin/web";
import { ownerWebPlugins, setOwnerWebPlugins, watchOwnerWebPlugins } from "../plugins";
import { ownerPluginsApi } from "./owner-plugins-api";
import { loadOwnerWebPlugins, type ImportPage } from "./owner-web-plugins";

const POLL_MS = 5_000;

export function useOwnerWebPlugins(): readonly WebPlugin[] {
  return useSyncExternalStore(watchOwnerWebPlugins, ownerWebPlugins);
}

export function useLiveOwnerWebPlugins(owner: boolean, load?: ImportPage): void {
  const shown = useRef<string | undefined>(undefined);
  useQuery({
    queryKey: ["owner-plugins", "pages"],
    queryFn: async () => {
      const pages = await ownerPluginsApi.pages();
      const key = pages.map((page) => `${page.id}:${page.hash}`).join(",");
      const first = shown.current === undefined;
      const changed = shown.current !== key;
      shown.current = key;
      if (!first && changed) {
        setOwnerWebPlugins(await loadOwnerWebPlugins(() => Promise.resolve(pages), load));
      }
      return key;
    },
    enabled: owner,
    refetchInterval: POLL_MS,
    retry: false,
  });
}
