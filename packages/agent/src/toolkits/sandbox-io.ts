import {
  SandboxTimeoutError,
  type SandboxConnection,
  type SandboxExecResult,
  type SandboxFile,
} from "@tiny-agents/sandbox";
import type { ToolExecutionResult } from "@earendil-works/pi-durable";
import { truncated } from "../tool-text";
import { unifiedDiff } from "./coding-diff";
import { fail } from "./result";

export interface CommandResult {
  output: string;
  exitCode: number;
}

export { fail } from "./result";

const NO_SANDBOX = "Set up the sandbox in Settings → Features.";

export function sandboxHint(
  connection: SandboxConnection | undefined,
  setupHint: string | undefined,
): string | undefined {
  return setupHint ?? (connection ? undefined : NO_SANDBOX);
}

export function sandboxOrThrow(
  connection: SandboxConnection | undefined,
  setupHint: string | undefined,
): SandboxConnection {
  if (!connection) throw new Error(`Sandbox is not configured. ${setupHint ?? NO_SANDBOX}`);
  return connection;
}

const OUTPUT_BYTES = 60_000;
export const OUTPUT_CHARS = 30_000;
export const DEFAULT_FILE_BYTES = 1_000_000;
export const DEFAULT_READ_LINES = 2000;

export function middleOutTruncate(text: string, maxChars: number, logPath?: string): string {
  if (text.length <= maxChars) return text;
  const headChars = Math.floor(maxChars * 0.45);
  const tailChars = maxChars - headChars;
  const omittedChars = text.length - maxChars;
  const middle = text.slice(headChars, text.length - tailChars);
  const omittedLines = middle.split("\n").length - 1;
  const where = logPath ? ` Full output: ${logPath}` : "";
  const marker = `\n… [${omittedChars} chars / ~${omittedLines} lines omitted.${where}] …\n`;
  return `${text.slice(0, headChars)}${marker}${text.slice(text.length - tailChars)}`;
}

export function fenceOutput(text: string): string {
  if (!text) return "";
  return `<sandbox_output>\n${text}\n</sandbox_output>`;
}

const SIGNAL_NAMES: Readonly<Record<number, string>> = {
  129: "SIGHUP",
  130: "SIGINT",
  131: "SIGQUIT",
  137: "SIGKILL",
  141: "SIGPIPE",
  143: "SIGTERM",
};

export function annotateExit(
  exitCode: number,
  command: string,
): { benign: boolean; note?: string } {
  if (exitCode === 0) return { benign: true };
  const signal = SIGNAL_NAMES[exitCode];
  if (signal) return { benign: false, note: `terminated by ${signal} (exit ${exitCode})` };
  const trimmed = command.trim();
  if (exitCode === 1 && /(^|[|&;\s])(grep|rg|ag|ack|diff)\b/.test(trimmed)) {
    const isDiff = /(^|[|&;\s])diff\b/.test(trimmed);
    return { benign: true, note: isDiff ? "exit 1 (files differ)" : "exit 1 (no matches)" };
  }
  return { benign: false };
}

export function windowOf(
  text: string,
  offset: number,
  limit: number,
  cut: boolean,
  maxChars = OUTPUT_CHARS,
): string {
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  const total = lines.length;
  if (offset === 1 && total <= limit && text.length <= maxChars && !cut) return text;
  if (offset > total) return `[The file has ${total} lines.]`;
  const taken: string[] = [];
  let chars = 0;
  for (const line of lines.slice(offset - 1, offset - 1 + limit)) {
    if (taken.length > 0 && chars + line.length > maxChars) break;
    taken.push(line.length > maxChars ? `${line.slice(0, maxChars)}…` : line);
    chars += line.length + 1;
  }
  const last = offset + taken.length - 1;
  const body = taken.join("\n");
  if (last < total) {
    return `${body}\n\n[Lines ${offset}-${last} of ${total}. Pass offset ${last + 1} to read on.]`;
  }
  if (cut) return `${body}\n\n[Lines ${offset}-${last}. The file is over 1 MB: read on with exec.]`;
  return body;
}

export async function applyTextEdit(
  connection: SandboxConnection,
  fullPath: string,
  displayPath: string,
  args: { old_text: string; new_text: string; replace_all?: boolean },
): Promise<ToolExecutionResult> {
  const file = await connection.readFile(fullPath, { maxBytes: DEFAULT_FILE_BYTES });
  const before = file.truncated ? undefined : utf8TextOf(file);
  if (before === undefined) {
    return fail(`${displayPath} is binary or over 1 MB. Change it with a shell command instead.`);
  }
  const pieces = before.split(args.old_text);
  const matches = pieces.length - 1;
  if (matches === 0) {
    return fail(`old_text was not found in ${displayPath}. Nothing was written.`);
  }
  if (matches > 1 && !args.replace_all) {
    return fail(
      `old_text matches ${matches} places in ${displayPath}. Add surrounding lines to pick one, or pass replace_all. Nothing was written.`,
    );
  }
  const after = pieces.join(args.new_text);
  if (after === before) return fail("new_text is the same as old_text. Nothing was written.");
  await connection.writeFile(fullPath, after);
  const diff = truncated(unifiedDiff(displayPath, before, after), OUTPUT_CHARS);
  return { output: [{ type: "text", text: diff }], details: { diff: { path: displayPath, diff } } };
}

function combined(result: SandboxExecResult, maxChars = OUTPUT_CHARS): CommandResult {
  const text = (
    result.stdout.toString("utf8") + (result.stderr ? `\n${result.stderr}` : "")
  ).trimEnd();
  return {
    output: middleOutTruncate(text, maxChars),
    exitCode: result.exitCode,
  };
}

export async function execCapped(
  connection: SandboxConnection,
  command: string,
  options: { timeoutMs: number; stdin?: string; signal?: AbortSignal; maxChars?: number },
  afterTimeout = "",
): Promise<CommandResult> {
  const { maxChars, ...execOptions } = options;
  try {
    return combined(
      await connection.exec(command, { ...execOptions, maxBytes: OUTPUT_BYTES }),
      maxChars ?? OUTPUT_CHARS,
    );
  } catch (error) {
    if (error instanceof SandboxTimeoutError) {
      throw new Error(
        `Command timed out after ${Math.round(options.timeoutMs / 1000)}s.${afterTimeout}`,
        { cause: error },
      );
    }
    throw error;
  }
}

export function utf8TextOf(file: SandboxFile): string | undefined {
  return looksUtf8(trimPartialRune(file.bytes)) ? file.bytes.toString("utf8") : undefined;
}

function trimPartialRune(buffer: Buffer): Buffer {
  for (let drop = 0; drop < 4 && buffer.length - drop > 0; drop++) {
    const last = buffer[buffer.length - 1 - drop];
    const need = last < 0x80 ? 0 : last < 0xe0 ? 1 : last < 0xf0 ? 2 : 3;
    if (need === 0) return buffer.subarray(0, buffer.length - drop);
    const start = buffer.length - 1 - drop - (need - 1);
    if (start >= 0 && buffer[start] >= 0xc0) return buffer.subarray(0, start);
  }
  return buffer;
}

function looksUtf8(buffer: Buffer): boolean {
  return !buffer.toString("utf8").includes("�");
}
