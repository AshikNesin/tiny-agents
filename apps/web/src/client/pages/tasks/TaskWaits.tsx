import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { KeyRound } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import type { Task } from "../../../shared/api/tasks";
import type { ChatToolCall } from "../../lib/chat-types";
import {
  OwnerActionsProvider,
  type OwnerActions,
  useHttpOwnerActions,
  useOwnerDecision,
} from "../../lib/owner-actions";
import { chatSessions } from "../../store/chats";
import { tasksApi } from "../../lib/tasks-api";
import { vaultApprovalText, type ToolLabelCatalog } from "../../lib/tool-call-text";
import { viewOf } from "../../lib/tool-call-view";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useTaskMutations, useTaskThread } from "../../queries/tasks";
import { HandoffSummary } from "../../components/HandoffSummary";
import { ToolRow } from "../../components/chat-message/ToolRow";
import { QuestionCard } from "../../components/QuestionCard";
import { useAimApprovals } from "../../lib/approval-keys";
import { ApprovalDecision } from "../../components/chat-message/tool-cards";

export function useTaskOwnerActions(
  task: Task,
  onChanged: () => Promise<void>,
  onResolved?: (taskId: number) => void,
): OwnerActions {
  const mutations = useTaskMutations();
  return useMemo<OwnerActions>(
    () => ({
      decideApproval: async (taskId, decision, options = {}) => {
        await mutations.decide.mutateAsync({ id: task.id, taskId, decision, ...options });
        onResolved?.(taskId);
        await onChanged();
      },
      answerQuestions: async (taskId, answers) => {
        await mutations.answer.mutateAsync({
          id: task.id,
          taskId,
          ...(answers ? { answers } : { dismissed: true }),
        });
        onResolved?.(taskId);
        await onChanged();
      },
      approvalIntent: (taskId) => tasksApi.approvalIntent({ params: { id: task.id, taskId } }),
    }),
    [mutations.decide, mutations.answer, task.id, onChanged, onResolved],
  );
}

const WAITING = new Set(["awaiting_approval", "awaiting_answer"]);

const PAYLOAD_PRE =
  "block max-h-44 min-w-0 overflow-auto whitespace-pre-wrap wrap-anywhere font-mono text-xs leading-5 text-foreground select-text [scrollbar-width:thin]";

function InlineApproval(props: {
  call: ChatToolCall & { taskId: number };
  labels: ToolLabelCatalog;
  actions: OwnerActions;
  botName: string;
}) {
  return <ApprovalDecision {...props} variant="inline" />;
}

function InlineVaultApproval({
  call,
  actions,
  botName,
}: {
  call: ChatToolCall & { taskId: number; vault: NonNullable<ChatToolCall["vault"]> };
  actions: OwnerActions;
  botName: string;
}) {
  const { busy, pending, run } = useOwnerDecision("Failed to answer", { settle: false });
  const decide = (key: string, decision: "approved" | "denied", grant?: boolean) =>
    run(() => actions.decideApproval(call.taskId, decision, { grant }), key);
  const text = vaultApprovalText(call, botName);

  return (
    <div
      role="group"
      aria-label={text.title}
      aria-busy={busy || undefined}
      className={cn("flex min-w-0 flex-col gap-2 transition-opacity", busy && "opacity-70")}
    >
      <div className="flex min-w-0 items-start gap-2">
        <KeyRound aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <span className="min-w-0 text-[13px] leading-snug font-medium text-foreground wrap-anywhere">
          {text.title}
        </span>
      </div>
      {text.command !== undefined && (
        <div className="rounded-lg border border-border/70 bg-background px-2.5 py-2">
          <pre className={PAYLOAD_PRE}>{text.command}</pre>
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground wrap-anywhere select-text">
        {text.description}
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-busy={pending === "deny" || undefined}
          disabled={busy}
          onClick={() => void decide("deny", "denied")}
        >
          {pending === "deny" ? "Denying…" : "Deny"}
        </Button>
        {call.vault.grantable && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-busy={pending === "grant" || undefined}
            disabled={busy}
            onClick={() => void decide("grant", "approved", true)}
            title={text.grantHint}
          >
            For this chat
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          aria-busy={pending === "approve" || undefined}
          disabled={busy}
          onClick={() => void decide("approve", "approved")}
        >
          {pending === "approve" ? "Approving…" : "Approve once"}
        </Button>
      </div>
    </div>
  );
}

export function TaskWaitsInPlace({
  task,
  onChanged,
  aimed = false,
}: {
  task: Task;
  onChanged: () => Promise<void>;
  aimed?: boolean;
}) {
  const thread = useTaskThread(task.id);
  const { refresh } = thread;
  const [resolvedIds, setResolvedIds] = useState<number[]>([]);
  const markResolved = useMemo(
    () => (taskId: number) =>
      setResolvedIds((current) => (current.includes(taskId) ? current : [...current, taskId])),
    [],
  );
  const changed = useMemo(
    () => async () => {
      await Promise.all([refresh(), onChanged()]);
    },
    [refresh, onChanged],
  );
  const taskActions = useTaskOwnerActions(task, changed, markResolved);
  const actions = useMemo(
    () => ({ ...taskActions, skipHint: "Or open the task and reply to skip these questions." }),
    [taskActions],
  );
  const open = (thread.latest?.messages ?? []).flatMap((message) =>
    (message.toolCalls ?? []).filter(
      (call) =>
        WAITING.has(call.status) &&
        (call.taskId === undefined || !resolvedIds.includes(call.taskId)),
    ),
  );
  const openHandoffs = task.code.filter((handoff) => handoff.status === "needs_user");
  const hasExpectedWaits = task.waits.approvals + task.waits.questions > 0;

  if (open.length === 0 && openHandoffs.length === 0) {
    if (thread.status === "loading" && hasExpectedWaits) {
      return (
        <div
          aria-hidden="true"
          className="flex flex-col gap-2 border-t border-border/60 bg-muted/20 px-3.5 py-2.5"
        >
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-7 w-40 animate-pulse rounded-md bg-muted" />
        </div>
      );
    }
    return null;
  }

  return (
    <WaitCards
      calls={open}
      handoffs={openHandoffs}
      actions={actions}
      botName={task.bot?.name ?? "The bot"}
      aimed={aimed}
    />
  );
}

export function BotWaitsInPlace({
  botId,
  botName,
  aimed = false,
}: {
  botId: string;
  botName: string;
  aimed?: boolean;
}) {
  const session = useStore(chatSessions.store, (s) => s.sessions[botId]);
  useEffect(() => {
    chatSessions.open(botId, null);
    return () => chatSessions.close(botId);
  }, [botId]);
  const http = useHttpOwnerActions(botId);
  const actions = useMemo(
    () => ({ ...http, skipHint: "Or open the chat and reply to skip these questions." }),
    [http],
  );
  const open = (session?.messages ?? []).flatMap((message) =>
    (message.toolCalls ?? []).filter(
      (call) => WAITING.has(call.status) && call.taskId !== undefined,
    ),
  );
  if (!session?.loaded && !session?.messages.length) {
    return (
      <div
        aria-hidden="true"
        className="flex flex-col gap-2 border-t border-border/60 bg-muted/20 px-3.5 py-2.5"
      >
        <div className="h-3.5 w-2/3 animate-pulse rounded bg-muted" />
        <div className="h-7 w-40 animate-pulse rounded-md bg-muted" />
      </div>
    );
  }
  return <WaitCards calls={open} handoffs={[]} actions={actions} botName={botName} aimed={aimed} />;
}

function WaitCards({
  calls,
  handoffs,
  actions,
  botName,
  aimed,
}: {
  calls: ChatToolCall[];
  handoffs: Task["code"];
  actions: OwnerActions;
  botName: string;
  aimed: boolean;
}) {
  const labels = useToolLabels();
  const approvals = useMemo(
    () =>
      aimed
        ? calls.flatMap((call) =>
            call.status === "awaiting_approval" && call.taskId !== undefined ? [call.taskId] : [],
          )
        : [],
    [aimed, calls],
  );
  useAimApprovals(approvals);
  if (calls.length === 0 && handoffs.length === 0) return null;
  return (
    <OwnerActionsProvider actions={actions}>
      <div className="flex flex-col divide-y divide-border/60 border-t border-border/60 bg-muted/20">
        {calls.map((call) => {
          const view = viewOf(call, { readOnly: false });
          return (
            <div key={call.id} data-waiting={view.anchor} className="min-w-0 px-3.5 py-2.5">
              {view.card === "vault-approval" ? (
                <InlineVaultApproval
                  call={{ ...call, taskId: call.taskId!, vault: call.vault! }}
                  actions={actions}
                  botName={botName}
                />
              ) : view.card === "approval" ? (
                <InlineApproval
                  call={{ ...call, taskId: call.taskId! }}
                  labels={labels}
                  actions={actions}
                  botName={botName}
                />
              ) : view.card === "question" ? (
                <QuestionCard
                  call={{ ...call, taskId: call.taskId!, questions: call.questions! }}
                  actions={actions}
                  botName={botName}
                />
              ) : (
                <ToolRow call={call} labels={labels} botName={botName} />
              )}
            </div>
          );
        })}
        {handoffs.map((handoff) => (
          <div key={handoff.id} className="min-w-0 px-3.5 py-2.5">
            <HandoffSummary handoff={handoff} actions compact />
          </div>
        ))}
      </div>
    </OwnerActionsProvider>
  );
}
