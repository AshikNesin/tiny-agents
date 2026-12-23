import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CodeHandoff, T3CodeStatus } from "../contract";
import { OPEN_HANDOFF_STATES } from "../../../shared/machines/handoff";
import { t3codeApi } from "./t3code-api";
import { TASKS_KEY } from "../../tasks/web/public";
import { onTasksChanged } from "../../../client/store/bots";
import { RESOURCE_MUTATION, useResource } from "../../../client/queries/resource";

const HANDOFFS_KEY = ["t3code", "handoffs"] as const;
const STATUS_KEY = ["t3code", "status"] as const;
const handoffKey = (id: string) => ["t3code", "handoff", id] as const;
const OPEN_POLL_MS = 4_000;

export const isOpenHandoff = (handoff: CodeHandoff) => OPEN_HANDOFF_STATES.includes(handoff.status);

const isChangingHandoff = (handoff: CodeHandoff) =>
  isOpenHandoff(handoff) || handoff.status === "stopping";

export const useHandoff = (id: string) =>
  useResource(
    handoffKey(id),
    () => t3codeApi.handoff({ params: { id } }),
    "Could not load the hand-off",
    {
      refetchInterval: (query) =>
        query.state.data && isChangingHandoff(query.state.data) ? OPEN_POLL_MS : false,
    },
  );

export function useHandoffs(enabled = true) {
  const resource = useResource(
    HANDOFFS_KEY,
    () => t3codeApi.handoffs(),
    "Could not load the hand-offs to T3 Code",
    {
      enabled,
      refetchInterval: (query) =>
        query.state.data?.some(isChangingHandoff) ? OPEN_POLL_MS : false,
    },
  );
  const { refresh } = resource;
  useEffect(() => onTasksChanged(() => void refresh()), [refresh]);
  return resource;
}

export const useT3CodeStatus = (enabled = true) =>
  useResource(STATUS_KEY, () => t3codeApi.status(), "Could not load the T3 Code connection", {
    enabled,
  });

export function useHandoffActions() {
  const client = useQueryClient();
  const show = async (handoff: CodeHandoff) => {
    client.setQueryData<CodeHandoff>(handoffKey(handoff.id), handoff);
    await Promise.all([
      client.invalidateQueries({ queryKey: HANDOFFS_KEY }),
      client.invalidateQueries({ queryKey: TASKS_KEY }),
    ]);
    return handoff;
  };
  const reply = useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) =>
      show(await t3codeApi.reply({ params: { id }, body: { text } })),
    ...RESOURCE_MUTATION,
  });
  const stop = useMutation({
    mutationFn: async (id: string) => show(await t3codeApi.stop({ params: { id } })),
    ...RESOURCE_MUTATION,
  });
  const dismiss = useMutation({
    mutationFn: async (id: string) => show(await t3codeApi.dismiss({ params: { id } })),
    ...RESOURCE_MUTATION,
  });
  return { reply, stop, dismiss };
}

export function useT3CodeActions() {
  const client = useQueryClient();
  const check = useMutation({
    mutationFn: async () => {
      const status = await t3codeApi.check();
      client.setQueryData<T3CodeStatus>(STATUS_KEY, status);
      return status;
    },
    ...RESOURCE_MUTATION,
  });
  return { check };
}
