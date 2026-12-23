import { type ComponentProps, type ReactNode, useState } from "react";
import { ChevronRight, KeyRound, Monitor, Shield } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import { gatedCall } from "@tiny-agents/agent/wire";
import { toast } from "sonner";
import { errorMessage } from "../../lib/errors";
import type { ChatToolCall } from "../../lib/chat-types";
import {
  approvalText,
  credentialRequestText,
  toolAskLabel,
  vaultApprovalText,
  type ToolLabelCatalog,
} from "../../lib/tool-call-text";
import { type OwnerActions, showLivePanel, useOwnerDecision } from "../../lib/owner-actions";
import { useCredentialRequest } from "../../../core-plugins/vault/web/public";
import { useWrittenIntent } from "../../lib/use-written-intent";
import { HighlightedCode } from "./HighlightedCode";
import { useApprovalCardKeys } from "../../lib/approval-keys";
import { CredentialRequestForm } from "../../../core-plugins/vault/web/public";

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
  hint,
  children,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean; hint?: string }) {
  return (
    <Button size="sm" aria-busy={pending || undefined} {...props}>
      {children}
      {hint && (
        <kbd
          aria-hidden="true"
          className="ms-0.5 hidden rounded border border-current/25 px-1 font-mono text-3xs leading-4 opacity-60 sm:inline pointer-coarse:hidden"
        >
          {hint}
        </kbd>
      )}
    </Button>
  );
}

function Disclosure({
  label,
  openLabel,
  children,
}: {
  label: string;
  openLabel: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex w-fit items-center gap-1 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={open}
      >
        <ChevronRight
          aria-hidden="true"
          className={cn("size-3 transition-transform duration-150", open && "rotate-90")}
        />
        {open ? openLabel : label}
      </button>
      {open && children}
    </div>
  );
}

export function ApprovalCard({
  call,
  labels,
  actions,
  botName,
  variant = "card",
}: {
  call: ChatToolCall & { taskId: number };
  labels: ToolLabelCatalog;
  actions: OwnerActions;
  botName: string;
  variant?: "card" | "inline";
}) {
  const { busy, pending, run } = useOwnerDecision("Failed to answer", { settle: false });
  const decide = (
    key: string,
    decision: "approved" | "denied",
    alwaysAllow?: string,
    everyBot?: boolean,
  ) =>
    run(async () => {
      await actions.decideApproval(call.taskId, decision, {
        alwaysAllow,
        ...(everyBot ? { everyBot } : {}),
      });
      if (alwaysAllow) allowedToast(alwaysAllow, everyBot === true);
    }, key);
  const allowedToast = (tool: string, everyBot: boolean) => {
    const forget = actions.forgetAlwaysAllow;
    toast(
      `${everyBot ? "Every bot" : botName} can now ${toolAskLabel(labels, tool)} without asking`,
      {
        description: "Take it back in the bot’s settings, under Runs without asking.",
        ...(forget
          ? {
              action: {
                label: "Undo",
                onClick: () =>
                  void forget(tool, everyBot).catch((error: unknown) =>
                    toast.error(errorMessage(error, "Failed to undo")),
                  ),
              },
            }
          : {}),
      },
    );
  };
  const keyed = useApprovalCardKeys(
    call.taskId,
    () => void decide("approve", "approved"),
    () => void decide("deny", "denied"),
  );
  const draft = approvalText(call, botName, labels);
  const written = useWrittenIntent(call, draft.wantsWrittenIntent, actions);
  const text = written ? approvalText(call, botName, labels, written) : draft;
  const inline = variant === "inline";
  const [hint, setHint] = useState<string | null>(null);
  const showHint = (next: string) => ({
    onPointerEnter: () => setHint(next),
    onPointerLeave: () => setHint(null),
    onFocus: () => setHint(next),
    onBlur: () => setHint(null),
  });
  const body = (
    <>
      <div className="flex min-w-0 items-start gap-2">
        <Shield
          aria-hidden="true"
          className={cn("mt-0.5 shrink-0 text-warning", inline ? "size-3.5" : "size-4")}
        />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span
            data-slot="approval-intent"
            className={cn(
              "min-w-0 leading-snug font-semibold text-foreground wrap-anywhere",
              inline ? "text-ui" : "text-sm",
            )}
          >
            {text.title}
          </span>
          <span
            data-slot="approval-target"
            className="min-w-0 truncate text-xs text-muted-foreground"
            title={text.target}
          >
            <span className="font-mono">{text.tool}</span>
            {text.target && <> · {text.target}</>}
          </span>
        </div>
      </div>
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
      {text.disclosure && (
        <Disclosure
          label={text.disclosure.label}
          openLabel={text.disclosure.label.replace("Show", "Hide")}
        >
          <DecisionSurface>
            <HighlightedCode
              value={text.disclosure.text}
              lang={text.disclosure.lang}
              className="max-h-56 text-foreground"
            />
          </DecisionSurface>
        </Disclosure>
      )}
      {text.foldedPayload !== undefined && (
        <Disclosure label="Read more" openLabel="Read less">
          <DecisionSurface>
            <pre className={PAYLOAD_PRE}>{text.foldedPayload}</pre>
          </DecisionSurface>
        </Disclosure>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <DecisionButton
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground/80 hover:text-foreground"
            pending={pending === "always"}
            disabled={busy}
            onClick={() => void decide("always", "approved", gatedCall(call).name)}
            title={text.alwaysAllowHint}
            {...showHint(text.alwaysAllowHint)}
          >
            Always allow
          </DecisionButton>
          <DecisionButton
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground/80 hover:text-foreground"
            pending={pending === "every-bot"}
            disabled={busy}
            onClick={() => void decide("every-bot", "approved", gatedCall(call).name, true)}
            title={text.allowEveryBotHint}
            {...showHint(text.allowEveryBotHint)}
          >
            Allow for every bot
          </DecisionButton>
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-1.5">
          <DecisionButton
            type="button"
            variant="outline"
            pending={pending === "deny"}
            disabled={busy}
            onClick={() => void decide("deny", "denied")}
            hint={keyed ? "D" : undefined}
            title={keyed ? "Deny (d)" : undefined}
          >
            {inline && pending === "deny" ? "Denying…" : "Deny"}
          </DecisionButton>
          <DecisionButton
            type="button"
            pending={pending === "approve"}
            disabled={busy}
            onClick={() => void decide("approve", "approved")}
            hint={keyed ? "A" : undefined}
            title={keyed ? "Approve (a)" : undefined}
          >
            {inline && pending === "approve" ? "Approving…" : "Approve"}
          </DecisionButton>
        </div>
      </div>
      <p
        data-testid="approval-hint"
        aria-hidden={hint ? undefined : true}
        className="text-muted-foreground -mt-1 truncate text-2xs"
      >
        {hint ? `${hint}.` : " "}
      </p>
    </>
  );
  return inline ? (
    <div
      role="group"
      aria-label={text.title}
      aria-busy={busy || undefined}
      className={cn("flex min-w-0 flex-col gap-2 transition-opacity", busy && "opacity-70")}
    >
      {body}
    </div>
  ) : (
    <DecisionCard label={text.title}>{body}</DecisionCard>
  );
}

export function VaultApprovalCard({
  call,
  actions,
  botName,
  variant = "card",
}: {
  call: ChatToolCall & { taskId: number; vault: NonNullable<ChatToolCall["vault"]> };
  actions: OwnerActions;
  botName: string;
  variant?: "card" | "inline";
}) {
  const { busy, pending, run } = useOwnerDecision("Failed to answer", { settle: false });
  const decide = (key: string, decision: "approved" | "denied", grant?: boolean) =>
    run(() => actions.decideApproval(call.taskId, decision, { grant }), key);
  const keyed = useApprovalCardKeys(
    call.taskId,
    () => void decide("approve", "approved"),
    () => void decide("deny", "denied"),
  );
  const text = vaultApprovalText(call, botName);
  const inline = variant === "inline";
  const body = (
    <>
      <div className="flex min-w-0 items-start gap-2">
        <KeyRound
          aria-hidden="true"
          className={cn("mt-0.5 shrink-0 text-warning", inline ? "size-3.5" : "size-4")}
        />
        <span
          className={cn(
            "min-w-0 leading-snug font-medium text-foreground wrap-anywhere",
            inline ? "text-ui" : "text-sm",
          )}
        >
          {text.title}
        </span>
      </div>
      {text.command !== undefined && (
        <DecisionSurface>
          <pre className={PAYLOAD_PRE}>{text.command}</pre>
        </DecisionSurface>
      )}
      <p
        className={cn(
          "leading-relaxed wrap-anywhere text-muted-foreground select-text",
          inline && "text-xs",
        )}
      >
        {text.description}
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
        <DecisionButton
          type="button"
          variant="outline"
          pending={pending === "deny"}
          disabled={busy}
          onClick={() => void decide("deny", "denied")}
          hint={keyed ? "D" : undefined}
          title={keyed ? "Deny (d)" : undefined}
        >
          {inline && pending === "deny" ? "Denying…" : "Deny"}
        </DecisionButton>
        {call.vault.grantable && (
          <DecisionButton
            type="button"
            variant="outline"
            pending={pending === "grant"}
            disabled={busy}
            onClick={() => void decide("grant", "approved", true)}
            title={text.grantHint}
          >
            For this chat
          </DecisionButton>
        )}
        <DecisionButton
          type="button"
          pending={pending === "approve"}
          disabled={busy}
          onClick={() => void decide("approve", "approved")}
          hint={keyed ? "A" : undefined}
          title={keyed ? "Approve once (a)" : undefined}
        >
          {inline && pending === "approve" ? "Approving…" : "Approve once"}
        </DecisionButton>
      </div>
    </>
  );
  return inline ? (
    <div
      role="group"
      aria-label={text.title}
      aria-busy={busy || undefined}
      className={cn("flex min-w-0 flex-col gap-2 transition-opacity", busy && "opacity-70")}
    >
      {body}
    </div>
  ) : (
    <DecisionCard label={text.title}>{body}</DecisionCard>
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
