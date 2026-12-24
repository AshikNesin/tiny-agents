import { useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { contractClient } from "@groot/shell/lib/contract-client";
import { usePageQuery } from "@groot/shell/lib/query-view";
import { type AppSetting, appSettingsContract } from "@groot/core/settings/app-settings.schema";

export type { AppSetting };

export const APP_SETTINGS_KEY = ["app-settings"] as const;

const appSettingsApi = contractClient(appSettingsContract);

const settingBody = (value: unknown, description?: string) => ({
  value: value as z.JSONType,
  metadata: { description },
});

export function useAppSettingsData() {
  const queryClient = useQueryClient();
  const settings = usePageQuery({
    queryKey: APP_SETTINGS_KEY,
    queryFn: () => appSettingsApi.list(),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: APP_SETTINGS_KEY });

  const save = async (key: string, value: unknown, description?: string): Promise<AppSetting> => {
    const saved = await appSettingsApi.upsert({
      params: { key },
      body: settingBody(value, description),
    });
    await refresh();
    return saved;
  };

  const create = async (
    key: string,
    value: unknown = {},
    description?: string,
  ): Promise<AppSetting> => {
    const trimmed = key.trim();
    if (!trimmed) throw new Error("Key is required");
    const known = queryClient.getQueryData<AppSetting[]>(APP_SETTINGS_KEY);
    if (known?.some((s) => s.key === trimmed)) {
      throw new Error(`A setting named “${trimmed}” already exists.`);
    }
    const created = await appSettingsApi.create({
      body: { key: trimmed, ...settingBody(value, description) },
    });
    await refresh();
    return created;
  };

  const remove = async (key: string): Promise<void> => {
    await appSettingsApi.remove({ params: { key } });
    await refresh();
  };

  return { settings, refresh, save, create, remove };
}
