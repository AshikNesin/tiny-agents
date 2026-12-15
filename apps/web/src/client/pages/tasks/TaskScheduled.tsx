import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { CalendarClock, Plus } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { useQueryClient } from "@tanstack/react-query";
import type { Routine, RoutineHook, RoutineRun } from "../../../shared/api/routines";
import { errorMessage } from "../../lib/errors";
import {
  heldRoutineKey,
  ROUTINES_PAGE_KEY,
  useRoutineMutations,
  useRoutines,
  type RoutinesPage,
} from "../../queries/routines";
import { apiClient } from "@groot/shell/lib/api";
import { routinesApi } from "../../lib/routines-api";
import { DELETE_HOLD_MS, holdDelete } from "../../lib/held-delete";
import { HookUrlDialog } from "./schedule/HookUrlDialog";
import { RoutineRow } from "./schedule/RoutineRow";
import { RoutineEditor } from "./schedule/RoutineEditor";
import { RecentRuns } from "./schedule/RoutineRunLists";
import { ROW_LIST, SectionLabel } from "./task-ui";
import { useOpenNewFromUrl } from "../../lib/open-from-url";

export function useScheduled(botId: string | null) {
  const resource = useRoutines();
  const routines = useMemo(
    () =>
      (resource.latest?.routines ?? []).filter(
        (routine) => botId === null || routine.botId === botId,
      ),
    [resource.latest, botId],
  );
  const runs = useMemo(() => {
    const ids = new Set(routines.map((routine) => routine.id));
    return (resource.latest?.runs ?? []).filter((run) => ids.has(run.routineId));
  }, [resource.latest, routines]);
  return {
    routines,
    runs,
    count: resource.latest ? routines.length : undefined,
    refresh: resource.refresh,
    status: resource.latest ? ("ready" as const) : resource.status,
    loadError: resource.loadError,
  };
}

export function TaskScheduled({
  routines,
  runs,
  refresh,
  status,
  loadError,
}: {
  routines: Routine[];
  runs: RoutineRun[];
  refresh: () => Promise<unknown>;
  status: "loading" | "failed" | "ready";
  loadError: string | null;
}) {
  const mutations = useRoutineMutations();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Routine | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hookFor, setHookFor] = useState<Routine | null>(null);

  const act = async (id: string, action: () => Promise<unknown>) => {
    setBusyId(id);
    try {
      await action();
      await refresh();
      return true;
    } catch (error) {
      toast.error(errorMessage(error, "That did not work"));
      await refresh();
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const setEnabled = (id: string, enabled: boolean) =>
    client.setQueryData<RoutinesPage>(ROUTINES_PAGE_KEY, (page) =>
      page
        ? {
            ...page,
            routines: page.routines.map((row) => (row.id === id ? { ...row, enabled } : row)),
          }
        : page,
    );

  const toggle = async (routine: Routine, enabled: boolean) => {
    setEnabled(routine.id, enabled);
    try {
      await mutations.update.mutateAsync({ id: routine.id, input: { enabled } });
    } catch (error) {
      setEnabled(routine.id, routine.enabled);
      toast.error(errorMessage(error, enabled ? "Couldn't resume it" : "Couldn't pause it"));
    }
    await refresh();
  };

  const remove = (routine: Routine) => {
    client.setQueryData<RoutinesPage>(ROUTINES_PAGE_KEY, (page) =>
      page ? { ...page, routines: page.routines.filter((row) => row.id !== routine.id) } : page,
    );
    const hold = holdDelete(heldRoutineKey(routine.id), (closing) => {
      if (closing) {
        void fetch(apiClient.url(`/routines/${encodeURIComponent(routine.id)}`), {
          method: "DELETE",
          credentials: "include",
          keepalive: true,
        });
        return;
      }
      routinesApi
        .remove({ params: { id: routine.id } })
        .catch((error: unknown) => toast.error(errorMessage(error, "Couldn't delete the schedule")))
        .finally(() => void refresh());
    });
    toast("Deleted", {
      description: routine.name,
      duration: DELETE_HOLD_MS,
      action: {
        label: "Undo",
        onClick: () => {
          if (hold.undo()) void refresh();
        },
      },
    });
  };

  const makeHook = async (routine: Routine, signed: boolean) => {
    let hook: RoutineHook | undefined;
    await act(routine.id, async () => {
      hook = await mutations.rotateHook.mutateAsync({ id: routine.id, signed });
    });
    return hook;
  };

  const runNow = async (routine: Routine) => {
    if (!(await act(routine.id, () => mutations.runNow.mutateAsync(routine.id)))) return;
    toast.success("Run started", {
      description: `${routine.botName} replies in its chat.`,
      action: { label: "Open chat", onClick: () => navigate(`/chats/${routine.botId}`) },
    });
  };

  const openEditor = (routine: Routine | null) => {
    setEditing(routine);
    setEditorOpen(true);
  };
  useOpenNewFromUrl(() => openEditor(null));

  return (
    <div className="space-y-6">
      <section aria-label="Schedules">
        <div className="flex items-center justify-between gap-2">
          <SectionLabel label="Schedules" count={routines.length} />
          <Button variant="ghost" size="sm" className="mb-1.5" onClick={() => openEditor(null)}>
            <Plus />
            New schedule
          </Button>
        </div>
        {status === "failed" ? (
          <ErrorState title="Couldn't load schedules" description={loadError} onRetry={refresh} />
        ) : status === "loading" ? (
          <SkeletonList rows={3} secondaryLine />
        ) : routines.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="Nothing is scheduled"
            description="Work a bot does on a schedule, or when a webhook is called, shows here."
          />
        ) : (
          <ul role="list" aria-label="Scheduled work" className={ROW_LIST}>
            {routines.map((routine) => (
              <RoutineRow
                key={routine.id}
                routine={routine}
                busy={busyId === routine.id}
                onEdit={() => openEditor(routine)}
                onDelete={() => remove(routine)}
                onHook={() => setHookFor(routine)}
                onRunNow={() => void runNow(routine)}
                onResume={() =>
                  void act(routine.id, () => mutations.resume.mutateAsync(routine.id))
                }
                onToggle={(enabled) => void toggle(routine, enabled)}
              />
            ))}
          </ul>
        )}
      </section>

      {runs.length > 0 && <RecentRuns runs={runs} />}

      <HookUrlDialog
        key={hookFor?.id ?? "none"}
        routine={hookFor}
        busy={hookFor !== null && busyId === hookFor.id}
        onMake={(signed) => makeHook(hookFor!, signed)}
        onOpenChange={(open) => {
          if (!open) setHookFor(null);
        }}
      />

      <RoutineEditor
        open={editorOpen}
        routine={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
          setEditorOpen(open);
        }}
        onSaved={async () => {
          setEditorOpen(false);
          setEditing(null);
          await refresh();
        }}
      />
    </div>
  );
}
