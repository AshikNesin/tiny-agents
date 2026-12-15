import { gatedCall } from "@tiny-agents/agent/wire";
import type { ChatToolCall } from "./chat-types";

export interface CodeArg {
  kind: "script" | "command";
  text: string;
  lang: "javascript" | "bash";
}

type IntentCall = Pick<ChatToolCall, "name" | "args">;

const SCRIPT_KEYS = ["code", "script"];
const COMMAND_KEYS = ["command", "cmd"];
const TARGET_LENGTH = 48;
const INTENT_LENGTH = 120;

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function clip(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}

function stringArg(args: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

export function codeArg(call: IntentCall): CodeArg | null {
  const { args } = gatedCall(call);
  const script = stringArg(args, SCRIPT_KEYS);
  if (script) return { kind: "script", text: script, lang: "javascript" };
  const command = stringArg(args, COMMAND_KEYS);
  if (command) return { kind: "command", text: command, lang: "bash" };
  return null;
}

export function statedIntent(call: IntentCall): string | undefined {
  const intent = gatedCall(call).args.intent;
  if (typeof intent !== "string") return undefined;
  const line = oneLine(intent);
  return line ? clip(line, INTENT_LENGTH) : undefined;
}

function pageOf(url: string): string {
  const bare = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/[/?#]+$/, "");
  return clip(bare, TARGET_LENGTH);
}

function urlIn(text: string): string | undefined {
  const absolute = text.match(/\bhttps?:\/\/[^\s'"`)<>\]]+/i)?.[0];
  if (absolute) return pageOf(absolute);
  const goto = text.match(/\.goto\(\s*['"`]([^'"`]+)['"`]/)?.[1];
  return goto ? pageOf(goto) : undefined;
}

function lastPart(path: string): string {
  const trimmed = path.replace(/^['"]|['"]$/g, "").replace(/\/+$/, "");
  return trimmed.split("/").pop() || trimmed;
}

export function commandParts(command: string): { program: string; dir?: string } {
  let dir: string | undefined;
  const steps = command
    .split(/&&|\|\||;|\||\n/)
    .map((step) => step.trim())
    .filter(Boolean);
  for (const step of steps) {
    const cd = step.match(/^cd\s+(?:--\s+)?(\S+)/);
    if (cd) {
      dir = lastPart(cd[1]);
      continue;
    }
    if (/^(export|set|source|\.)\s/.test(step)) continue;
    const words = step.split(/\s+/).filter((word) => !/^[A-Z_][A-Z0-9_]*=/.test(word));
    if (words.length === 0) continue;
    const head = lastPart(words[0]);
    const next = words[1];
    const sub = next && !next.startsWith("-") && next.length <= 24 ? ` ${next}` : "";
    return { program: clip(`${head}${sub}`, TARGET_LENGTH), ...(dir ? { dir } : {}) };
  }
  return { program: clip(oneLine(command), TARGET_LENGTH), ...(dir ? { dir } : {}) };
}

export function intentTarget(call: IntentCall): string | undefined {
  const { args } = gatedCall(call);
  const url = stringArg(args, ["url", "href"]);
  if (url) return pageOf(url);
  const code = codeArg(call);
  if (code?.kind === "command") return commandParts(code.text).program;
  if (code) return urlIn(code.text);
  const path = stringArg(args, ["path", "file_path", "file", "filename"]);
  if (path) return clip(path, TARGET_LENGTH);
  const host = stringArg(args, ["host", "domain"]);
  return host ? clip(host, TARGET_LENGTH) : undefined;
}

function scriptTools(text: string): string[] {
  const names = [...text.matchAll(/\btools\.([A-Za-z_][\w]*)/g)].map((match) => match[1]);
  return [...new Set(names)].slice(0, 2);
}

function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

export function draftIntent(call: IntentCall, askLabel: string): string {
  const { name, args } = gatedCall(call);
  const code = codeArg(call);
  const target = intentTarget(call);
  if (code?.kind === "command") {
    const { program, dir } = commandParts(code.text);
    return `Run ${program}${dir ? ` in ${dir}` : ""}`;
  }
  if (code) {
    const tools = scriptTools(code.text);
    const what =
      name === "browser_run"
        ? "Run browser code"
        : tools.length > 0
          ? `Run a script that uses ${tools.join(" and ")}`
          : "Run a script";
    return target ? `${what} on ${target}` : what;
  }
  if (name === "http_request") {
    const method = typeof args.method === "string" ? args.method : "GET";
    return `Send a ${method} request${target ? ` to ${target}` : ""}`;
  }
  return `${capitalize(askLabel)}${target ? ` ${target}` : ""}`;
}
