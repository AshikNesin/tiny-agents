import { SandboxTimeoutError, shQuote, type SandboxConnection } from "@tiny-agents/sandbox";
import { asSandboxError, SandboxError } from "./errors";

export interface RunOptions {
  cwd?: string;
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
  stdin?: string | Uint8Array;
  maxBytes?: number;
  signal?: AbortSignal;
}

export interface RunResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  output: string;
  truncated: boolean;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
  command: string;
}

export const DEFAULT_RUN_TIMEOUT_MS = 120_000;

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function shellLine(
  command: string,
  cwd: string | undefined,
  env: Readonly<Record<string, string>> | undefined,
): string {
  const lines: string[] = [];
  if (cwd !== undefined) lines.push(`cd -- ${shQuote(cwd)} || exit 1`);
  for (const [name, value] of Object.entries(env ?? {})) {
    if (!ENV_NAME.test(name)) {
      throw new SandboxError("invalid_argument", `Not a valid environment variable name: ${name}`);
    }
    lines.push(`export ${name}=${shQuote(value)}`);
  }
  lines.push(command);
  return lines.join("\n");
}

function joined(stdout: string, stderr: string): string {
  if (!stdout || !stderr) return stdout + stderr;
  return stdout.endsWith("\n") ? stdout + stderr : `${stdout}\n${stderr}`;
}

export async function runCommand(
  connection: SandboxConnection,
  command: string,
  cwd: string | undefined,
  options: RunOptions,
): Promise<RunResult> {
  const line = shellLine(command, cwd, options.env);
  const started = Date.now();
  const ended = (
    exitCode: number | null,
    stdout: string,
    stderr: string,
    extra: { truncated?: boolean; timedOut?: boolean; aborted?: boolean } = {},
  ): RunResult => ({
    ok: exitCode === 0,
    exitCode,
    stdout,
    stderr,
    output: joined(stdout, stderr),
    truncated: extra.truncated ?? false,
    timedOut: extra.timedOut ?? false,
    aborted: extra.aborted ?? false,
    durationMs: Date.now() - started,
    command,
  });
  try {
    const result = await connection.exec(line, {
      timeoutMs: options.timeoutMs ?? DEFAULT_RUN_TIMEOUT_MS,
      ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
      ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    return ended(result.exitCode, result.stdout.toString("utf8"), result.stderr, {
      truncated: result.truncated,
    });
  } catch (error) {
    if (error instanceof SandboxTimeoutError) return ended(null, "", "", { timedOut: true });
    if (options.signal?.aborted) return ended(null, "", "", { aborted: true });
    throw asSandboxError(error);
  }
}

export type Interpolation = string | number | readonly (string | number)[];

type Tagged = (strings: TemplateStringsArray, ...values: Interpolation[]) => Promise<RunResult>;

export interface Shell extends Tagged {
  (options: RunOptions): Tagged;
}

function quoted(value: Interpolation): string {
  if (typeof value === "string" || typeof value === "number") return shQuote(String(value));
  if (Array.isArray(value)) return value.map((item) => shQuote(String(item))).join(" ");
  throw new SandboxError("invalid_argument", "A $ value must be a string, a number or a list.");
}

function isTemplate(value: unknown): value is TemplateStringsArray {
  return Array.isArray(value) && "raw" in value;
}

export function shell(run: (command: string, options: RunOptions) => Promise<RunResult>): Shell {
  const tagged =
    (options: RunOptions): Tagged =>
    (strings, ...values) =>
      run(
        strings.reduce((line, part, at) => line + quoted(values[at - 1]!) + part),
        options,
      );
  return ((first: TemplateStringsArray | RunOptions, ...values: Interpolation[]) =>
    isTemplate(first) ? tagged({})(first, ...values) : tagged(first)) as Shell;
}
