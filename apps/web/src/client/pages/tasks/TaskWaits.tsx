import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { ChevronRight, KeyRound, MessageCircleQuestion, Shield } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { cn } from "@groot/ui/lib/utils";
import { gatedCall, MAX_ANSWER_TEXT } from "@tiny-agents/agent/wire";
import type { Task } from "../../../shared/api/tasks";
import type { ChatToolCall, OwnerAnswer, OwnerQuestion } from "../../lib/chat-types";
import {
  OwnerActionsProvider,
  type OwnerActions,
  useHttpOwnerActions,
  useOwnerDecision,
} from "../../lib/owner-actions";
import { chatSessions } from "../../store/chats";
import { approvalText, vaultApprovalText, type ToolLabelCatalog } from "../../lib/tool-call-text";
import { viewOf } from "../../lib/tool-call-view";
import { useToolLabels } from "../../lib/use-tool-labels";
import { useTaskMutations, useTaskThread } from "../../queries/tasks";
import { HandoffSummary } from "../../components/HandoffSummary";
import { ToolRow } from "../../components/chat-message/ToolRow";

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
    }),
    [mutations.decide, mutations.answer, task.id, onChanged, onResolved],
  );
}

const WAITING = new Set(["awaiting_approval", "awaiting_answer"]);

const PAYLOAD_PRE =
  "block max-h-44 min-w-0 overflow-auto whitespace-pre-wrap wrap-anywhere font-mono text-xs leading-5 text-foreground select-text [scrollbar-width:thin]";

function InlineApproval({
  call,
  labels,
  actions,
  botName,
}: {
  call: ChatToolCall & { taskId: number };
  labels: ToolLabelCatalog;
  actions: OwnerActions;
  botName: string;
}) {
  const { busy, pending, run } = useOwnerDecision("Failed to answer", { settle: false });
  const [showFull, setShowFull] = useState(false);
  const decide = (
    key: string,
    decision: "approved" | "denied",
    alwaysAllow?: string,
    everyBot?: boolean,
  ) =>
    run(
      () =>
        actions.decideApproval(call.taskId, decision, {
          alwaysAllow,
          ...(everyBot ? { everyBot } : {}),
        }),
      key,
    );
  const text = approvalText(call, botName, labels);

  return (
    <div
      role="group"
      aria-label={text.title}
      aria-busy={busy || undefined}
      className={cn("flex min-w-0 flex-col gap-2 transition-opacity", busy && "opacity-70")}
    >
      <div className="flex min-w-0 items-start gap-2">
        <Shield aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
        <span className="min-w-0 text-[13px] leading-snug font-medium text-foreground wrap-anywhere">
          {text.title}
        </span>
      </div>
      {text.facts && (
        <dl className="flex min-w-0 flex-col gap-1 rounded-lg border border-border/70 bg-background px-2.5 py-2 text-xs">
          {text.facts.map((fact) => (
            <div key={fact.label} className="flex min-w-0 gap-2">
              <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap wrap-anywhere text-foreground select-text">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {text.foldedPayload !== undefined && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <button
            type="button"
            onClick={() => setShowFull((v) => !v)}
            className="inline-flex w-fit items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            aria-expanded={showFull}
          >
            <ChevronRight
              aria-hidden="true"
              className={cn("size-3 transition-transform duration-150", showFull && "rotate-90")}
            />
            {showFull ? "Read less" : "Read more"}
          </button>
          {showFull && (
            <div className="rounded-lg border border-border/70 bg-background px-2.5 py-2">
              <pre className={PAYLOAD_PRE}>{text.foldedPayload}</pre>
            </div>
          )}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-busy={pending === "always" || undefined}
            disabled={busy}
            onClick={() => void decide("always", "approved", gatedCall(call).name)}
            title={text.alwaysAllowHint}
          >
            Always allow
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            aria-busy={pending === "every-bot" || undefined}
            disabled={busy}
            onClick={() => void decide("every-bot", "approved", gatedCall(call).name, true)}
            title={text.allowEveryBotHint}
          >
            Allow for every bot
          </Button>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-1.5">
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
          <Button
            type="button"
            size="sm"
            aria-busy={pending === "approve" || undefined}
            disabled={busy}
            onClick={() => void decide("approve", "approved")}
          >
            {pending === "approve" ? "Approving…" : "Approve"}
          </Button>
        </div>
      </div>
    </div>
  );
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

interface QuestionDraft {
  selected: string[];
  text: string;
}

function InlineQuestion({
  call,
  actions,
  botName,
}: {
  call: ChatToolCall & { taskId: number; questions: OwnerQuestion[] };
  actions: OwnerActions;
  botName: string;
}) {
  const { questions } = call;
  const { busy, pending, run } = useOwnerDecision("Failed to send your answers", { settle: false });
  const [drafts, setDrafts] = useState<QuestionDraft[]>(() =>
    questions.map(() => ({ selected: [], text: "" })),
  );

  const toggleOption = (questionIndex: number, label: string, multiple: boolean) => {
    setDrafts((current) =>
      current.map((draft, index) => {
        if (index !== questionIndex) return draft;
        const exists = draft.selected.includes(label);
        if (multiple) {
          return {
            ...draft,
            selected: exists
              ? draft.selected.filter((item) => item !== label)
              : [...draft.selected, label],
          };
        }
        return { ...draft, selected: exists ? [] : [label] };
      }),
    );
  };

  const setText = (questionIndex: number, text: string) => {
    setDrafts((current) =>
      current.map((draft, index) => (index === questionIndex ? { ...draft, text } : draft)),
    );
  };

  const canSend = drafts.some((draft) => draft.selected.length > 0 || draft.text.trim().length > 0);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSend || busy) return;
    const answers: OwnerAnswer[] = drafts.map((draft) => {
      const text = draft.text.trim();
      return text ? { selected: draft.selected, text } : { selected: draft.selected };
    });
    void run(() => actions.answerQuestions(call.taskId, answers), "send");
  };

  return (
    <form
      role="group"
      aria-label={`Questions from ${botName}`}
      aria-busy={busy || undefined}
      data-testid="question-card"
      onSubmit={submit}
      className={cn("flex min-w-0 flex-col gap-2.5 transition-opacity", busy && "opacity-70")}
    >
      <div className="flex min-w-0 flex-col gap-3">
        {questions.map((question, questionIndex) => {
          const draft = drafts[questionIndex] ?? { selected: [], text: "" };
          const hasOptions = Boolean(question.options?.length);
          return (
            <div key={questionIndex} className="flex min-w-0 flex-col gap-2">
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2">
                  <MessageCircleQuestion
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0 text-warning"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] leading-snug font-medium text-foreground wrap-anywhere">
                      {question.question}
                    </p>
                    {question.description && (
                      <p className="mt-0.5 text-xs text-muted-foreground wrap-anywhere">
                        {question.description}
                      </p>
                    )}
                  </div>
                </div>
                {questionIndex === 0 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                    disabled={busy}
                    onClick={() =>
                      void run(() => actions.answerQuestions(call.taskId, null), "dismiss")
                    }
                    title="Let the bot go on without your answers"
                  >
                    Dismiss
                  </Button>
                )}
              </div>
              {hasOptions && (
                <div className="flex min-w-0 flex-wrap gap-1.5">
                  {question.options!.map((option) => {
                    const selected = draft.selected.includes(option.label);
                    return (
                      <button
                        key={option.label}
                        type="button"
                        aria-pressed={selected}
                        disabled={busy}
                        onClick={() =>
                          toggleOption(questionIndex, option.label, Boolean(question.multiple))
                        }
                        title={option.description}
                        className={cn(
                          "max-w-full rounded-full border px-2.5 py-1 text-left text-xs font-medium wrap-anywhere focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border/80 bg-background text-foreground hover:bg-muted/70",
                        )}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <Input
                  aria-label={question.question}
                  placeholder={hasOptions ? "Or type another answer…" : "Type your reply…"}
                  maxLength={MAX_ANSWER_TEXT}
                  autoComplete="off"
                  className="h-8 min-w-36 flex-1 bg-background text-xs sm:text-[13px]"
                  value={draft.text}
                  disabled={busy}
                  onChange={(event) => setText(questionIndex, event.target.value)}
                />
                {questionIndex === questions.length - 1 && (
                  <Button
                    type="submit"
                    size="sm"
                    disabled={busy || !canSend}
                    aria-busy={pending === "send" || undefined}
                  >
                    {pending === "send" ? "Sending…" : "Send"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {actions.skipHint && (
        <p className="text-[11px] text-muted-foreground/75">{actions.skipHint}</p>
      )}
    </form>
  );
}

export function TaskWaitsInPlace({
  task,
  onChanged,
}: {
  task: Task;
  onChanged: () => Promise<void>;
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
    />
  );
}

export function BotWaitsInPlace({ botId, botName }: { botId: string; botName: string }) {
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
  if (!session?.loaded) {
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
  return <WaitCards calls={open} handoffs={[]} actions={actions} botName={botName} />;
}

function WaitCards({
  calls,
  handoffs,
  actions,
  botName,
}: {
  calls: ChatToolCall[];
  handoffs: Task["code"];
  actions: OwnerActions;
  botName: string;
}) {
  const labels = useToolLabels();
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
                <InlineQuestion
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
