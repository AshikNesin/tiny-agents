import { useCallback, useEffect } from "react";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import type { FeatureName, Features, FeaturesData, OptionsData } from "../../shared/api/options";
import { readStored, readStoredJson, writeStored } from "../lib/browser-storage";
import { optionsApi } from "../lib/options-api";
import { useResource } from "./resource";

const OPTIONS_KEY = ["options"] as const;
const FEATURES_KEY = ["features"] as const;

export const useOptions = () =>
  useResource(OPTIONS_KEY, () => optionsApi.list(), "Failed to load settings");

export const useFeatures = () =>
  useResource(FEATURES_KEY, () => optionsApi.features(), "Failed to load features");

export const useSandboxKey = (place: string) =>
  useResource(
    ["features", "sandbox", "key", place],
    () => optionsApi.sandboxKey(),
    "Failed to load the sandbox SSH key",
  );

export function useFeatureFlags(): Features | undefined {
  const features = useFeatures();
  return features.status === "ready" ? features.data.features : undefined;
}

const NAV_FEATURES_KEY = "tiny-agents:nav-features";
const storedFeatures = z.record(z.string(), z.boolean());

export function useNavFeatures(): Partial<Features> | undefined {
  const live = useFeatureFlags();
  useEffect(() => {
    if (!live) return;
    const next = JSON.stringify(live);
    if (readStored(NAV_FEATURES_KEY) !== next) writeStored(NAV_FEATURES_KEY, next);
  }, [live]);
  if (live) return live;
  const remembered = storedFeatures.safeParse(readStoredJson(NAV_FEATURES_KEY));
  return remembered.success ? remembered.data : undefined;
}

export function useFeatureOn(name: FeatureName): boolean {
  const features = useFeatures();
  return features.status === "ready" && features.data.features[name];
}

export function usePluginOn(id: string): boolean | undefined {
  const features = useFeatures();
  return features.status === "ready" ? features.data.plugins.includes(id) : undefined;
}

export function useSaveOption() {
  const client = useQueryClient();
  return async (key: string, value: string) => {
    try {
      client.setQueryData<OptionsData>(
        OPTIONS_KEY,
        await optionsApi.save({ params: { key }, body: { value } }),
      );
    } catch (error) {
      await client.invalidateQueries({ queryKey: OPTIONS_KEY });
      throw error;
    }
  };
}

export function useSaveFeature() {
  const client = useQueryClient();
  return async (name: FeatureName, on: boolean) => {
    try {
      client.setQueryData<FeaturesData>(
        FEATURES_KEY,
        await optionsApi.saveFeature({ params: { name }, body: { on } }),
      );
    } catch (error) {
      await client.invalidateQueries({ queryKey: FEATURES_KEY });
      throw error;
    } finally {
      await client.invalidateQueries({ queryKey: OPTIONS_KEY });
    }
  };
}

export function useReloadOptions() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: OPTIONS_KEY }), [client]);
}
