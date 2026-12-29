import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useResource } from "../../../client/queries/resource";
import type { SaveDeepgramKeyBody, SaveVoiceCallSettingsBody, VoiceSampleBody } from "../contract";
import { callsApi } from "./calls-api";

const CALLS_SETTINGS_KEY = ["calls", "settings"] as const;
const DOWNLOAD_POLL_MS = 1_000;

export function useCallSettings(enabled = true) {
  return useResource(
    CALLS_SETTINGS_KEY,
    () => callsApi.settings(),
    "Could not load voice call settings",
    {
      enabled,
      refetchInterval: ({ state }) =>
        state.data?.localVoice.state === "downloading" ? DOWNLOAD_POLL_MS : false,
    },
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

export function useSaveDeepgramKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveDeepgramKeyBody) => callsApi.saveDeepgramKey({ body }),
    onSuccess: (data) => {
      queryClient.setQueryData(CALLS_SETTINGS_KEY, data);
    },
  });
}

export function useDeleteDeepgramKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => callsApi.deleteDeepgramKey(),
    onSuccess: (data) => {
      queryClient.setQueryData(CALLS_SETTINGS_KEY, data);
    },
  });
}

export function useDownloadLocalVoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => callsApi.downloadLocalVoice(),
    onSuccess: (data) => {
      queryClient.setQueryData(CALLS_SETTINGS_KEY, data);
    },
  });
}

export function useLocalVoiceSample() {
  return useMutation({
    mutationFn: (body: VoiceSampleBody) => callsApi.localVoiceSample({ body }),
  });
}
