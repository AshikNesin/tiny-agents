import { oneLine as collapse } from "@tiny-agents/std";
import { gatedCall } from "@tiny-agents/agent/wire";
import type { ChatToolCall } from "./chat-types";
import { formatDuration } from "./format";
import { isActive, viewOf } from "./tool-call-view";
import { codeArg, draftIntent, intentTarget, statedIntent } from "./tool-intent";

type ToolLabels = Record<string, string>;

export interface ToolLabelCatalog {
  done: ToolLabels;
  ask: ToolLabels;
  toolkit: ToolLabels;
}

export const NO_TOOL_LABELS: ToolLabelCatalog = { done: {}, ask: {}, toolkit: {} };

export function toolLabelCatalog(
  capabilities: { name: string; tools: { name: string; label: string; askLabel?: string }[] }[],
): ToolLabelCatalog {
  const tools = capabilities.flatMap((capability) => capability.tools);
  return {
    done: Object.fromEntries(tools.map((tool) => [tool.name, tool.label])),
    ask: Object.fromEntries(
      tools.flatMap((tool) => (tool.askLabel ? [[tool.name, tool.askLabel]] : [])),
    ),
    toolkit: Object.fromEntries(
      capabilities.flatMap((capability) =>
        capability.tools.map((tool) => [tool.name, capability.name]),
      ),
    ),
  };
}

export function toolLabel(labels: ToolLabelCatalog, name: string): string {
  if (labels.done[name]) return labels.done[name];
  const via = name.match(/^mcp__([a-z0-9-]+)__(.+)$/);
  if (via) {
    const pretty = via[2].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return `${pretty} via ${via[1]}`;
  }
  return name.replace(/_/g, " ");
}

export function toolAskLabel(labels: ToolLabelCatalog, name: string): string {
  return labels.ask[name] ?? `use ${toolLabel(labels, name)}`;
}

const SUMMARY_CAP = 300;

const APPROVAL_SUMMARY_CAP = 80;

const CODE_KEYS = new Set(["command", "cmd", "code", "script"]);

function oneLine(value: string, cap = SUMMARY_CAP): string {
  const lines = value.trim().split(/\r?\n/);
  let text = collapse(lines[0]);
  let cut = lines.length > 1;
  if (text.length > cap) {
    text = text.slice(0, cap).trimEnd();
    cut = true;
  }
  return cut ? `${text}…` : text;
}

interface ArgSummary {
  text: string;
  code: boolean;
}

function argSummaryParts(call: ChatToolCall, cap = SUMMARY_CAP): ArgSummary {
  const args = call.args ?? {};
  for (const key of ["title", "query", "url", "name", "id", "to", "text"]) {
    const value = args[key];
    if (typeof value === "string" && value.trim())
      return { text: oneLine(value, cap), code: false };
  }
  const [key, first] = Object.entries(args).find(([name]) => name !== "intent") ?? [];
  return typeof first === "string" && first.trim()
    ? { text: oneLine(first, cap), code: CODE_KEYS.has(key!) }
    : { text: "", code: false };
}

export function argSummary(call: ChatToolCall): string {
  return argSummaryParts(call).text;
}

export interface StepParts {
  name: string;
  label: string;
  intent?: string;
  detail: string;
  code: boolean;
}

export function stepParts(call: ChatToolCall, labels: ToolLabelCatalog): StepParts {
  call = { ...call, ...gatedCall(call) };
  const label = call.name === "load_skill" ? "Loaded a skill" : toolLabel(labels, call.name);
  const script = codeArg(call);
  const { text: detail, code } = script
    ? { text: oneLine(script.text), code: true }
    : argSummaryParts(call);
  const draft = script ? draftIntent(call, toolAskLabel(labels, call.name)) : undefined;
  const intent = statedIntent(call) ?? (draft === `Run ${detail}` ? undefined : draft);
  return { name: call.name, label, ...(intent ? { intent } : {}), detail, code };
}

export function stepTitle(call: ChatToolCall, labels: ToolLabelCatalog): string {
  const { label, intent, detail } = stepParts(call, labels);
  const lead = intent ?? label;
  return detail ? `${lead} ${detail}` : lead;
}

const PAYLOAD_FOLD = 120;

export function approvalPayload(call: ChatToolCall): string {
  const args = call.args ?? {};
  for (const key of ["instructions", "append"]) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return argSummary(call);
}

interface ApprovalFact {
  label: string;
  value: string;
}

function newBotFacts(args: Record<string, unknown>): ApprovalFact[] {
  const text = (key: string) => {
    const value = args[key];
    return typeof value === "string" ? value.trim() : "";
  };
  const instructions = text("instructions");
  return [
    ...(text("description") ? [{ label: "Description", value: text("description") }] : []),
    { label: "Model", value: text("model") || "default model" },
    ...(instructions.length > PAYLOAD_FOLD
      ? []
      : [{ label: "Instructions", value: instructions || "(none)" }]),
  ];
}

interface ApprovalDisclosure {
  label: string;
  text: string;
  lang: "javascript" | "bash";
}

export interface ApprovalText {
  title: string;
  tool: string;
  target?: string;
  wantsWrittenIntent: boolean;
  disclosure?: ApprovalDisclosure;
  facts?: ApprovalFact[];
  alwaysAllowHint: string;
  allowEveryBotHint: string;
  foldedPayload?: string;
}

function labelled(labels: ToolLabelCatalog, name: string): boolean {
  return Boolean(labels.done[name] || labels.ask[name]);
}

export function approvalText(
  call: ChatToolCall,
  botName: string,
  labels: ToolLabelCatalog,
  written?: string,
): ApprovalText {
  call = { ...call, ...gatedCall(call) };
  const ask = toolAskLabel(labels, call.name);
  const stated = statedIntent(call);
  const script = codeArg(call);
  const intent = call.asking ?? stated ?? written ?? (script ? draftIntent(call, ask) : undefined);
  const summary = argSummaryParts(call, APPROVAL_SUMMARY_CAP).text;
  const payload = approvalPayload(call);
  const target = intentTarget(call);
  return {
    title: intent
      ? `${botName} wants to ${midSentence(intent)}`
      : `${botName} wants to ${ask}${summary ? `: “${summary}”` : ""}`,
    tool: call.name,
    ...(target ? { target } : {}),
    wantsWrittenIntent:
      !call.asking && !stated && (script !== null || !labelled(labels, call.name)),
    ...(script
      ? {
          disclosure: {
            label: script.kind === "script" ? "Show script" : "Show command",
            text: script.text,
            lang: script.lang,
          },
        }
      : {}),
    alwaysAllowHint: `Approve, and let ${botName} ${ask} without asking`,
    allowEveryBotHint: `Approve, and let every bot ${ask} without asking`,
    ...(call.name === "create_bot" ? { facts: newBotFacts(call.args ?? {}) } : {}),
    ...(!script && payload.length > PAYLOAD_FOLD ? { foldedPayload: payload } : {}),
  };
}

export function expiryText(expiresAt: number | undefined, now = Date.now()): string {
  if (expiresAt === undefined) return "";
  const minutes = Math.max(0, Math.ceil((expiresAt - now) / 60_000));
  return ` Expires in ${minutes === 1 ? "1 minute" : `${minutes} minutes`}.`;
}

const VAULT_VERB: Record<string, string> = {
  browser_fill_secret: "fill",
  browser_enter_code: "enter a code from",
  computer_fill_secret: "type",
  http_request: "send",
};

export interface VaultApprovalText {
  title: string;
  command?: string;
  description: string;
  grantHint: string;
}

export function vaultApprovalText(
  call: ChatToolCall & { vault: NonNullable<ChatToolCall["vault"]> },
  botName: string,
  now = Date.now(),
): VaultApprovalText {
  const { vault } = call;
  const what = vault.card ? `${vault.card.brand} ••${vault.card.last4}` : vault.label;
  const expiry = expiryText(call.expiresAt, now);
  const grantHint = `Approve and stop asking about ${vault.handle} in this chat`;
  if (vault.tool === "exec" || vault.tool === "run_command") {
    const env = vault.env ?? [];
    return {
      title: `${botName} wants to run a command with ${what}`,
      command: vault.target,
      description: `${env.join(", ")} ${vault.env?.length === 1 ? "is" : "are"} set for this command only, and it can reach only ${vault.hosts?.join(", ") || "nothing"}. ${botName} never sees the value, but the command can use it: check what it does.${expiry}`,
      grantHint,
    };
  }
  if (vault.tool === "browser_save_secret") {
    const hosts = vault.hosts?.length ? ` (allowed hosts: ${vault.hosts.join(", ")})` : "";
    return {
      title: `${botName} wants to save ${what} from ${vault.target} to the vault`,
      description: `The value is read straight from the page and saved under ${vault.handle}${hosts}; ${botName} never sees it.${expiry}`,
      grantHint,
    };
  }
  const verb = VAULT_VERB[vault.tool] ?? "use";
  const where = vault.tool === "http_request" ? `to ${vault.target}` : `on ${vault.target}`;
  const into =
    vault.tool === "http_request"
      ? "into the request"
      : vault.tool === "computer_fill_secret"
        ? "into that window on the computer, and only if it is in front"
        : "into the page";
  return {
    title: `${botName} wants to ${verb} ${what} ${where}`,
    description: `${vault.username ? `As ${vault.username}. ` : ""}The value goes straight ${into}; ${botName} never sees it.${expiry}`,
    grantHint,
  };
}

export function credentialRequestText(
  call: ChatToolCall & { credentials: NonNullable<ChatToolCall["credentials"]> },
  botName: string,
  now = Date.now(),
): { title: string; description: string } {
  const { credentials } = call;
  const host = URL.canParse(credentials.origin)
    ? new URL(credentials.origin).host
    : credentials.origin;
  return {
    title: `${botName} needs you on ${host}`,
    description: `${credentials.title}. What you type is filled into the page and never shown to ${botName}.${expiryText(call.expiresAt, now)}`,
  };
}

export function approvalNote(
  note: string | undefined,
  approval: ChatToolCall["approval"],
): string | undefined {
  if (!note && approval !== "approved" && approval !== "auto" && approval !== "yolo") {
    return undefined;
  }
  const lead = note ?? "";
  const sep = note ? " · " : "";
  if (approval === "approved") return note ? `${note} · approved by you` : lead;
  if (approval === "auto") return `${lead}${sep}auto-approved`;
  if (approval === "yolo") return `${lead}${sep}ran without asking`;
  return lead;
}

export function durationText(call: ChatToolCall): string | undefined {
  if (call.durationMs === undefined) return undefined;
  const waited = call.waitedMs
    ? ` · waited ${formatDuration(call.waitedMs, { precision: "seconds" })} for you`
    : "";
  return `${formatDuration(call.durationMs)}${waited}`;
}

export const META_TOOLS = new Set(["find_tools", "call_tool", "codemode"]);

const SUMMARY_PARTS = 3;

export function workedMs(
  calls: readonly ChatToolCall[],
  startedAt: number,
  createdAt: number,
): number {
  const toolTime = calls.reduce((sum, call) => sum + (call.durationMs ?? 0), 0);
  const waited = calls.reduce((sum, call) => sum + (call.waitedMs ?? 0), 0);
  return Math.max(toolTime, createdAt - startedAt - waited, 0);
}

function plural(noun: string): string {
  if (/(s|x|z|ch|sh)$/.test(noun)) return `${noun}es`;
  if (/[^aeiou]y$/.test(noun)) return `${noun.slice(0, -1)}ies`;
  return `${noun}s`;
}

const PREPOSITION = /^(to|from|in|into|on|onto|with|for|of|at|by)$/;

function counted(label: string, count: number): string {
  if (count === 1) return label;
  const one = label.match(/^(\S+) an? (.+)$/);
  if (!one) return `${label} ${count} times`;
  const words = one[2].split(" ");
  const end = words.findIndex((word) => PREPOSITION.test(word));
  const noun = (end > 0 ? end : words.length) - 1;
  words[noun] = plural(words[noun]);
  return `${one[1]} ${count} ${words.join(" ")}`;
}

function midSentence(part: string): string {
  return /^[A-Z][a-z]/.test(part) ? part[0].toLowerCase() + part.slice(1) : part;
}

export function workSummary(calls: ChatToolCall[], labels: ToolLabelCatalog): string {
  const counts = new Map<string, number>();
  for (const call of calls) {
    if (META_TOOLS.has(call.name)) continue;
    const { label } = stepParts(call, labels);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (counts.size === 0) return `Used tools (${calls.length} actions)`;
  const parts = [...counts].map(([label, count]) => counted(label, count));
  const shown = parts.length > SUMMARY_PARTS ? parts.slice(0, SUMMARY_PARTS - 1) : parts;
  const rest = [...counts.values()].slice(shown.length).reduce((sum, count) => sum + count, 0);
  const tail = rest > 0 ? [`${rest} more ${rest === 1 ? "step" : "steps"}`] : [];
  const words = [...shown, ...tail].map((part, i) => (i === 0 ? part : midSentence(part)));
  return words.length === 1
    ? words[0]
    : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export interface WorkInput {
  status: string;
  toolCalls: ChatToolCall[];
  reasoning?: string;
  startedAt: number;
  createdAt: number;
}

export interface WorkLine {
  title: string;
  step?: StepParts;
  live: boolean;
  failed?: string;
  duration?: string;
}

export function workLine(
  work: WorkInput,
  labels: ToolLabelCatalog,
  now = Date.now(),
): WorkLine | null {
  const calls = work.toolCalls;
  if (calls.length === 0 && !work.reasoning) return null;
  const failed = calls.filter((call) => viewOf(call).phase === "failed").length;
  const failedText = failed > 0 ? { failed: `· ${failed} failed` } : {};
  if (work.status === "streaming") {
    const active = calls.findLast(isActive);
    return {
      title: active ? stepTitle(active, labels) : "Thinking…",
      ...(active ? { step: stepParts(active, labels) } : {}),
      live: true,
      ...failedText,
      duration: formatDuration(Math.max(0, now - work.startedAt), { precision: "seconds" }),
    };
  }
  const elapsed = workedMs(calls, work.startedAt, work.createdAt);
  const title =
    calls.length === 0
      ? "Thought"
      : calls.length === 1
        ? stepTitle(calls[0], labels)
        : workSummary(calls, labels);
  return {
    title,
    ...(calls.length === 1 ? { step: stepParts(calls[0], labels) } : {}),
    live: false,
    ...failedText,
    ...(elapsed > 0 ? { duration: formatDuration(elapsed) } : {}),
  };
}
