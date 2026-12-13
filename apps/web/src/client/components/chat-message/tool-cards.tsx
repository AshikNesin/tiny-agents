import { type ComponentProps, useState } from "react";
import { Hand, KeyRound } from "lucide-react";
import { Button } from "@groot/ui/button";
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
import { Spinner } from "../ui/spinner";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@groot/ui/item";

function DecisionButton({
  pending,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }) {
  return (
    <Button size="xs" aria-busy={pending || undefined} {...props}>
      {pending && <Spinner className="size-3" aria-hidden />}
      {props.children}
    </Button>
  );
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
    <Item className="border-primary/40 bg-primary/5 my-1 max-w-lg">
      <ItemContent>
        <ItemTitle>{text.title}</ItemTitle>
        {text.facts && (
          <dl className="space-y-0.5 text-xs">
            {text.facts.map((fact) => (
              <div key={fact.label} className="flex gap-1.5">
                <dt className="text-muted-foreground shrink-0">{fact.label}</dt>
                <dd className="min-w-0 break-words whitespace-pre-wrap">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {text.foldedPayload !== undefined ? (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setShowFull((v) => !v)}
              className="text-muted-foreground hover:text-foreground text-xs font-medium underline underline-offset-4"
              aria-expanded={showFull}
            >
              {showFull ? "Read less" : "Read more"}
            </button>
            {showFull && (
              <pre className="bg-muted max-h-64 overflow-auto rounded-md p-2 font-mono text-xs whitespace-pre-wrap">
                {text.foldedPayload}
              </pre>
            )}
          </div>
        ) : null}
        <ItemDescription>Nothing runs until you answer.</ItemDescription>
      </ItemContent>
      <ItemActions className="flex flex-col items-stretch gap-1.5">
        <DecisionButton
          pending={pending === "deny"}
          disabled={busy}
          onClick={() => decide("deny", "denied")}
        >
          Deny
        </DecisionButton>
        <DecisionButton
          variant="outline"
          pending={pending === "approve"}
          disabled={busy}
          onClick={() => decide("approve", "approved")}
        >
          Approve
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
      </ItemActions>
    </Item>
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
    <Item className="border-primary/40 bg-primary/5 my-1 max-w-lg">
      <ItemContent>
        <ItemTitle>
          <KeyRound className="size-4" />
          {text.title}
        </ItemTitle>
        {text.command !== undefined && (
          <pre className="bg-muted max-h-40 overflow-auto rounded-md p-2 font-mono text-xs whitespace-pre-wrap">
            {text.command}
          </pre>
        )}
        <ItemDescription>{text.description}</ItemDescription>
      </ItemContent>
      <ItemActions className="flex flex-col items-stretch gap-1.5">
        <DecisionButton
          pending={pending === "deny"}
          disabled={busy}
          onClick={() => decide("deny", "denied")}
        >
          Deny
        </DecisionButton>
        <DecisionButton
          variant="outline"
          pending={pending === "approve"}
          disabled={busy}
          onClick={() => decide("approve", "approved")}
        >
          Approve once
        </DecisionButton>
        {call.vault.grantable && (
          <DecisionButton
            variant="ghost"
            pending={pending === "grant"}
            disabled={busy}
            onClick={() => decide("grant", "approved", true)}
            title={text.grantHint}
          >
            For this chat
          </DecisionButton>
        )}
      </ItemActions>
    </Item>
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
    <Item className="border-primary/40 bg-primary/5 my-1 max-w-lg" data-testid="credential-card">
      <ItemContent className="gap-3">
        <ItemTitle>
          <KeyRound className="size-4" />
          {text.title}
        </ItemTitle>
        <ItemDescription>{call.credentials.purpose}</ItemDescription>
        {request ? (
          <CredentialRequestForm taskId={call.taskId} request={request} />
        ) : (
          <ItemDescription>
            {resource.status === "failed" ? resource.loadError : "Loading…"}
          </ItemDescription>
        )}
      </ItemContent>
    </Item>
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
    <Item className="border-primary/40 bg-primary/5 my-1 max-w-lg" data-testid="takeover-card">
      <ItemContent>
        <ItemTitle>
          <Hand className="size-4" />
          {botName} needs you on the computer
        </ItemTitle>
        <ItemDescription>
          {call.takeover.reason} You have control; {botName} waits and takes no screenshots until
          you are done.
        </ItemDescription>
      </ItemContent>
      <ItemActions className="flex flex-col items-stretch gap-1.5">
        <Button size="xs" onClick={() => showLivePanel("computer")}>
          Open computer
        </Button>
        {actions.handBackComputer && (
          <Button
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => run(() => actions.handBackComputer!())}
          >
            I'm done
          </Button>
        )}
      </ItemActions>
    </Item>
  );
}
