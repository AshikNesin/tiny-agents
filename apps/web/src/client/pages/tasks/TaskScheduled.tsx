import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { CalendarClock, Plus } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState } from "@groot/ui/empty-state";
import { useConfirm } from "@groot/ui/primitives";
import type { Routine, RoutineHook, RoutineRun } from "../../../shared/api/routines";
import { errorMessage } from "../../lib/errors";
import { useRoutineMutations, useRoutines } from "../../queries/routines";
import { HookUrlDialog } from "./schedule/HookUrlDialog";
import { RoutineRow } from "./schedule/RoutineRow";
import { RoutineEditor } from "./schedule/RoutineEditor";
import { RecentRuns } from "./schedule/RoutineRunLists";
import { ROW_LIST, SectionLabel } from "./task-ui";

function scheduledFor(routines: Routine[] | undefined, botId: string | null): Routine[] {
  return (routines ?? []).filter(
    (routine) => routine.enabled && !routine.done && (botId === null || routine.botId === botId),
  );
}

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
    count: scheduledFor(resource.latest?.routines, botId).length,
    refresh: resource.refresh,
  };
}

export function TaskScheduled({
  routines,
  runs,
  refresh,
}: {
  routines: Routine[];
  runs: RoutineRun[];
  refresh: () => Promise<unknown>;
}) {
  const mutations = useRoutineMutations();
  const confirm = useConfirm();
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

  const remove = async (routine: Routine) => {
    const confirmed = await confirm({
      title: `Delete "${routine.name}"?`,
      description: "The schedule and its run history are permanently deleted.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;
    if (await act(routine.id, () => mutations.remove.mutateAsync(routine.id))) {
      toast.success("Schedule deleted");
    }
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
        {routines.length === 0 ? (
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
                onDelete={() => void remove(routine)}
                onHook={() => setHookFor(routine)}
                onRunNow={() => void runNow(routine)}
                onResume={() =>
                  void act(routine.id, () => mutations.resume.mutateAsync(routine.id))
                }
                onToggle={(enabled) =>
                  void act(routine.id, () =>
                    mutations.update.mutateAsync({ id: routine.id, input: { enabled } }),
                  )
                }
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
