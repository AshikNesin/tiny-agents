import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useResource } from "../../../client/queries/resource";
import type { SaveVoiceCallSettingsBody } from "../contract";
import { callsApi } from "./calls-api";

const CALLS_SETTINGS_KEY = ["calls", "settings"] as const;

export function useCallSettings(enabled = true) {
  return useResource(
    CALLS_SETTINGS_KEY,
    () => callsApi.settings(),
    "Could not load voice call settings",
    { enabled },
  );
}

export function useSaveCallSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveVoiceCallSettingsBody) => callsApi.saveSettings({ body }),
    onSuccess: (data) => {
      queryClient.setQueryData(CALLS_SETTINGS_KEY, data);
    },
  });
}
