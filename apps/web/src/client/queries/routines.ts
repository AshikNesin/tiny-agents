import { useMutation } from "@tanstack/react-query";
import type {
  Routine,
  RoutineCreateBody,
  RoutineRun,
  RoutineUpdateBody,
} from "../../shared/api/routines";
import { routinesApi } from "../lib/routines-api";
import { RESOURCE_MUTATION, useResource } from "./resource";

const RECENT_RUNS = 10;
const RUNNING_POLL_MS = 4_000;

export const useRoutines = () =>
  useResource(
    ["routines", "page"],
    async (): Promise<{ routines: Routine[]; runs: RoutineRun[] }> => {
      const [routines, recent] = await Promise.all([
        routinesApi.list(),
        routinesApi.recentRuns({ query: { limit: RECENT_RUNS } }),
      ]);
      return { routines, runs: recent.runs };
    },
    "Failed to load routines",
    {
      refetchInterval: (query) =>
        query.state.data?.runs.some((run) => run.status === "running") ? RUNNING_POLL_MS : false,
    },
  );

export const useRoutineList = () =>
  useResource(["routines", "list"], () => routinesApi.list(), "Failed to load scheduled work");

export function useRoutineMutations() {
  const create = useMutation({
    mutationFn: (input: RoutineCreateBody) => routinesApi.create({ body: input }),
    ...RESOURCE_MUTATION,
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: RoutineUpdateBody }) =>
      routinesApi.update({ params: { id }, body: input }),
    ...RESOURCE_MUTATION,
  });
  const remove = useMutation({
    mutationFn: (id: string) => routinesApi.remove({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const resume = useMutation({
    mutationFn: (id: string) => routinesApi.resume({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const runNow = useMutation({
    mutationFn: (id: string) => routinesApi.runNow({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const rotateHook = useMutation({
    mutationFn: ({ id, signed }: { id: string; signed: boolean }) =>
      routinesApi.rotateHook({ params: { id }, body: { signed } }),
    ...RESOURCE_MUTATION,
  });
  return { create, update, remove, resume, runNow, rotateHook };
}
