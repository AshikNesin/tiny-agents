import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useResource } from "../../../client/queries/resource";
import type {
  SaveDeepgramKeyBody,
  SavePiSpeechServerBody,
  SaveVoiceCallSettingsBody,
  VoiceSampleBody,
} from "../contract";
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

export function useSavePiSpeechServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: SavePiSpeechServerBody) => callsApi.savePiSpeechServer({ body }),
    onSuccess: (data) => {
      queryClient.setQueryData(CALLS_SETTINGS_KEY, data);
    },
  });
}

export function useDeletePiSpeechServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => callsApi.deletePiSpeechServer(),
    onSuccess: (data) => {
      queryClient.setQueryData(CALLS_SETTINGS_KEY, data);
    },
  });
}

export function usePiSpeechSample() {
  return useMutation({
    mutationFn: (body: VoiceSampleBody) => callsApi.piSpeechSample({ body }),
  });
}
