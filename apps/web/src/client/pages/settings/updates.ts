import { useCallback, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { UpdatePhase, UpdateStatus, UpdateView } from "../../../shared/local-updates";
import { errorMessage } from "../../lib/errors";
import { updatesApi } from "../../lib/updates-api";
import { RESOURCE_MUTATION, useResource } from "../../queries/resource";

const UPDATES_KEY = ["system", "update"] as const;
const POLL_MS = 2000;
const BUSY: UpdatePhase[] = ["checking", "building", "restarting"];

const useUpdateView = (busy: (view: UpdateView | undefined) => boolean) =>
  useResource(UPDATES_KEY, () => updatesApi.get(), "Could not load updates", {
    refetchInterval: (query) => (busy(query.state.data) ? POLL_MS : false),
  });

function useUpdateMutations() {
  const client = useQueryClient();
  const show = (view: UpdateView) => client.setQueryData<UpdateView>(UPDATES_KEY, view);
  const check = useMutation({
    mutationFn: async () => show(await updatesApi.check()),
    ...RESOURCE_MUTATION,
  });
  const apply = useMutation({
    mutationFn: async () => show(await updatesApi.apply()),
    ...RESOURCE_MUTATION,
  });
  return { check, apply };
}

export function pollOutcome(
  status: UpdateStatus | null | undefined,
  updatingFrom: string | null,
): "reload" | "update-failed" | "keep-polling" {
  if (!updatingFrom || !status) return "keep-polling";
  if (status.phase === "failed") return "update-failed";
  if (status.phase === "idle" && status.current.sha !== updatingFrom) return "reload";
  return "keep-polling";
}

export function isBusy(status: UpdateStatus | null, updatingFrom: string | null): boolean {
  return updatingFrom !== null || (status !== null && BUSY.includes(status.phase));
}

export function useUpdates() {
  const [updatingFrom, setUpdatingFrom] = useState<string | null>(null);
  const resource = useUpdateView((latest) => isBusy(latest?.status ?? null, updatingFrom));
  const { refresh } = resource;
  const view = resource.latest ?? null;
  const mutations = useUpdateMutations();
  const applying = mutations.apply.isPending;

  const status = view?.status ?? null;
  const busy = isBusy(status, updatingFrom);

  const outcome = applying ? "keep-polling" : pollOutcome(status, updatingFrom);
  useEffect(() => {
    if (outcome === "reload") window.location.reload();
    if (outcome === "update-failed") setUpdatingFrom(null);
  }, [outcome]);

  const check = useCallback(async () => {
    try {
      await mutations.check.mutateAsync();
      setTimeout(() => void refresh(), 500);
    } catch (error) {
      toast.error(errorMessage(error, "Could not check for updates"));
    }
  }, [mutations.check, refresh]);

  const apply = useCallback(async () => {
    if (!status) return;
    setUpdatingFrom(status.current.sha);
    try {
      await mutations.apply.mutateAsync();
    } catch (error) {
      setUpdatingFrom(null);
      toast.error(errorMessage(error, "Could not start the update"));
    }
  }, [status, mutations.apply]);

  return { view, status, busy, updatingFrom, check, apply };
}
