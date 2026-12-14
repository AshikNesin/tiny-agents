import { type ComponentProps, type ReactNode, useState } from "react";
import { Button } from "@groot/ui/button";
import { Card, CardDescription, CardTitle } from "@groot/ui/card";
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

function DecisionCard({ className, ...props }: ComponentProps<typeof Card>) {
  return (
    <Card
      className={cn("w-full max-w-xl gap-3 rounded-2xl border border-border p-4 ring-0", className)}
      {...props}
    />
  );
}

function DecisionActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}

const PAYLOAD =
  "bg-muted/50 border-border max-h-64 overflow-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap";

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
    <DecisionCard>
      <CardTitle>{text.title}</CardTitle>
      {text.facts && (
        <dl className="space-y-0.5 text-[13px]">
          {text.facts.map((fact) => (
            <div key={fact.label} className="flex gap-1.5">
              <dt className="text-muted-foreground shrink-0">{fact.label}</dt>
              <dd className="min-w-0 break-words whitespace-pre-wrap">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {text.foldedPayload !== undefined ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowFull((v) => !v)}
            className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
            aria-expanded={showFull}
          >
            {showFull ? "Read less" : "Read more"}
          </button>
          {showFull && <pre className={PAYLOAD}>{text.foldedPayload}</pre>}
        </div>
      ) : null}
      <DecisionActions>
        <DecisionButton
          pending={pending === "approve"}
          disabled={busy}
          onClick={() => decide("approve", "approved")}
        >
          Approve
        </DecisionButton>
        <DecisionButton
          variant="outline"
          pending={pending === "deny"}
          disabled={busy}
          onClick={() => decide("deny", "denied")}
        >
          Deny
        </DecisionButton>
        <DecisionButton
          variant="ghost"
          pending={pending === "always"}
          disabled={busy}
          onClick={() => decide("always", "approved", gatedCall(call).name)}
          title={text.alwaysAllowHint}
        >
          Always allow
        </DecisionButton>
        <DecisionButton
          variant="ghost"
          pending={pending === "every-bot"}
          disabled={busy}
          onClick={() => decide("every-bot", "approved", gatedCall(call).name, true)}
          title={text.allowEveryBotHint}
        >
          Allow for every bot
        </DecisionButton>
      </DecisionActions>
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
    <DecisionCard>
      <CardTitle>{text.title}</CardTitle>
      {text.command !== undefined && <pre className={PAYLOAD}>{text.command}</pre>}
      <CardDescription className="text-[13px]">{text.description}</CardDescription>
      <DecisionActions>
        <DecisionButton
          pending={pending === "approve"}
          disabled={busy}
          onClick={() => decide("approve", "approved")}
        >
          Approve once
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
          variant="ghost"
          pending={pending === "deny"}
          disabled={busy}
          onClick={() => decide("deny", "denied")}
        >
          Deny
        </DecisionButton>
      </DecisionActions>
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
    <DecisionCard data-testid="credential-card">
      <CardTitle>{text.title}</CardTitle>
      <CardDescription className="text-[13px]">{call.credentials.purpose}</CardDescription>
      {request ? (
        <CredentialRequestForm taskId={call.taskId} request={request} />
      ) : (
        <CardDescription className="text-[13px]">
          {resource.status === "failed" ? resource.loadError : "Loading…"}
        </CardDescription>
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
  return (
    <DecisionCard data-testid="takeover-card">
      <CardTitle>{botName} needs you on the computer</CardTitle>
      <CardDescription className="text-[13px]">
        {call.takeover.reason} You have control; {botName} waits and takes no screenshots until you
        are done.
      </CardDescription>
      <DecisionActions>
        <Button size="sm" onClick={() => showLivePanel("computer")}>
          Open computer
        </Button>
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
      </DecisionActions>
    </DecisionCard>
  );
}
