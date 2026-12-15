import { type ComponentProps, type ReactNode, useState } from "react";
import { ChevronRight, KeyRound, Monitor, Shield } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import { gatedCall } from "@tiny-agents/agent/wire";
import type { ChatToolCall } from "../../lib/chat-types";
import {
  approvalText,
  credentialRequestText,
  vaultApprovalText,
  type ToolLabelCatalog,
} from "../../lib/tool-call-text";
import { type OwnerActions, showLivePanel, useOwnerDecision } from "../../lib/owner-actions";
import { useCredentialRequest } from "../../queries/vault";
import { CredentialRequestForm } from "../vault/CredentialRequestForm";

function DecisionCard({
  className,
  label,
  ...props
}: ComponentProps<typeof Card> & { label: string }) {
  return (
    <Card
      role="group"
      aria-label={label}
      className={cn(
        "my-1.5 w-full max-w-xl min-w-0 gap-2.5 rounded-xl border border-border/70 p-3 text-xs ring-0",
        className,
      )}
      {...props}
    />
  );
}

function DecisionHeader({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {icon}
      </span>
      <span className="min-w-0 text-sm leading-snug font-medium text-foreground wrap-anywhere">
        {title}
      </span>
    </div>
  );
}

function DecisionSurface({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-background px-2.5 py-2",
        className,
      )}
      {...props}
    />
  );
}

const PAYLOAD_PRE =
  "block max-h-56 min-w-0 overflow-auto whitespace-pre-wrap wrap-anywhere font-mono text-xs leading-5 text-foreground select-text [scrollbar-width:thin]";

function DecisionButton({
  pending,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }) {
  return <Button size="sm" aria-busy={pending || undefined} {...props} />;
}

export function ApprovalCard({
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
    <DecisionCard label={text.title}>
      <DecisionHeader icon={<Shield className="size-4 text-warning" />} title={text.title} />
      {text.facts && (
        <DecisionSurface>
          <dl className="flex flex-col gap-1 text-xs">
            {text.facts.map((fact) => (
              <div key={fact.label} className="flex min-w-0 gap-2">
                <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
                <dd className="min-w-0 whitespace-pre-wrap wrap-anywhere text-foreground select-text">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
        </DecisionSurface>
      )}
      {text.foldedPayload !== undefined ? (
        <div className="flex min-w-0 flex-col gap-2">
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
            <DecisionSurface>
              <pre className={PAYLOAD_PRE}>{text.foldedPayload}</pre>
            </DecisionSurface>
          )}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <DecisionButton
            size="xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            pending={pending === "always"}
            disabled={busy}
            onClick={() => decide("always", "approved", gatedCall(call).name)}
            title={text.alwaysAllowHint}
          >
            Always allow
          </DecisionButton>
          <DecisionButton
            size="xs"
            variant="ghost"
            className="text-muted-foreground hover:text-foreground"
            pending={pending === "every-bot"}
            disabled={busy}
            onClick={() => decide("every-bot", "approved", gatedCall(call).name, true)}
            title={text.allowEveryBotHint}
          >
            Allow for every bot
          </DecisionButton>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-1.5">
          <DecisionButton
            variant="outline"
            pending={pending === "deny"}
            disabled={busy}
            onClick={() => decide("deny", "denied")}
          >
            Deny
          </DecisionButton>
          <DecisionButton
            pending={pending === "approve"}
            disabled={busy}
            onClick={() => decide("approve", "approved")}
          >
            Approve
          </DecisionButton>
        </div>
      </div>
    </DecisionCard>
  );
}

export function VaultApprovalCard({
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
    <DecisionCard label={text.title}>
      <DecisionHeader icon={<KeyRound className="size-4 text-warning" />} title={text.title} />
      {text.command !== undefined && (
        <DecisionSurface>
          <pre className={PAYLOAD_PRE}>{text.command}</pre>
        </DecisionSurface>
      )}
      <p className="leading-relaxed wrap-anywhere text-muted-foreground select-text">
        {text.description}
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
        <DecisionButton
          variant="outline"
          pending={pending === "deny"}
          disabled={busy}
          onClick={() => decide("deny", "denied")}
        >
          Deny
        </DecisionButton>
        {call.vault.grantable && (
          <DecisionButton
            variant="outline"
            pending={pending === "grant"}
            disabled={busy}
            onClick={() => decide("grant", "approved", true)}
            title={text.grantHint}
          >
            For this chat
          </DecisionButton>
        )}
        <DecisionButton
          pending={pending === "approve"}
          disabled={busy}
          onClick={() => decide("approve", "approved")}
        >
          Approve once
        </DecisionButton>
      </div>
    </DecisionCard>
  );
}

export function CredentialRequestCard({
  call,
  botName,
}: {
  call: ChatToolCall & {
    taskId: number;
    credentials: NonNullable<ChatToolCall["credentials"]>;
  };
  botName: string;
}) {
  const text = credentialRequestText(call, botName);
  const resource = useCredentialRequest(call.taskId);
  const request = resource.latest ?? null;
  return (
    <DecisionCard label={text.title} data-testid="credential-card">
      <DecisionHeader icon={<KeyRound className="size-4 text-info" />} title={text.title} />
      <p className="leading-relaxed wrap-anywhere text-muted-foreground">
        {call.credentials.purpose}
      </p>
      {request ? (
        <CredentialRequestForm taskId={call.taskId} request={request} />
      ) : (
        <p className="text-muted-foreground">
          {resource.status === "failed" ? resource.loadError : "Loading…"}
        </p>
      )}
    </DecisionCard>
  );
}

export function TakeoverCard({
  call,
  actions,
  botName,
}: {
  call: ChatToolCall & { takeover: NonNullable<ChatToolCall["takeover"]> };
  actions: OwnerActions;
  botName: string;
}) {
  const { busy, run } = useOwnerDecision("Failed to hand the computer back", { settle: false });
  const title = `${botName} needs you on the computer`;
  return (
    <DecisionCard label={title} data-testid="takeover-card">
      <DecisionHeader icon={<Monitor className="size-4 text-warning" />} title={title} />
      <p className="leading-relaxed wrap-anywhere text-muted-foreground">
        {call.takeover.reason} You have control; {botName} waits and takes no screenshots until you
        are done.
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
        {actions.handBackComputer && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run(() => actions.handBackComputer!())}
          >
            I'm done
          </Button>
        )}
        <Button size="sm" onClick={() => showLivePanel("computer")}>
          Open computer
        </Button>
      </div>
    </DecisionCard>
  );
}
