import { posix } from "node:path";
import type { ToolExecutionResult } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import type { GateHooks } from "../approvals";
import type { Capability } from "../capabilities";
import { defineToolkit, tool } from "../toolkit";
import { VAULT_RULE, VaultError, type VaultBroker, type VaultItemMeta } from "../vault";
import {
  checkEnvName,
  commandHosts,
  CONFINED_EXITS,
  confinedCommand,
  MAX_COMMAND_SECRETS,
  parseEgressList,
  type EgressEntry,
} from "./sandbox-egress";
import {
  exitSentinel,
  shQuote,
  type EgressProxy,
  type SandboxConnection,
} from "@tiny-agents/sandbox";
import { errorText as message } from "../tool-text";
import {
  annotateExit,
  applyTextEdit,
  DEFAULT_FILE_BYTES,
  DEFAULT_READ_LINES,
  execCapped,
  fail,
  fenceOutput,
  OUTPUT_CHARS,
  sandboxHint,
  sandboxOrThrow,
  utf8TextOf,
  windowOf,
  type CommandResult,
} from "./sandbox-io";
import { SandboxProcessRegistry, sessionSnapshotCommand } from "./sandbox-process";
import {
  safeMessage,
  vaultUseAllFromSink,
  vaultGatePlan,
  type IntendedUse,
  type IntendedUses,
} from "./vault";

export interface SandboxToolkitOptions {
  connection?: SandboxConnection;
  setupHint?: string;
  defaultTimeoutSecs?: number;
  vault?: VaultBroker;
  egressAllowlist?: string;
  egressProxy?: EgressProxy;
  maxOutputChars?: number;
}

const CODEMODE_TIMEOUT_MS = 30_000;
const CODEMODE_MAX_CALLS = 30;

const CODEMODE_PRELUDE = `
const sandbox = {
  exec: (command, opts = {}) => __sandbox({ op: "exec", command: String(command), cwd: opts.cwd ?? null }),
  read: (path, opts = {}) => __sandbox({ op: "read", path: String(path), offset: opts.offset ?? 1, limit: opts.limit ?? 2000 }),
  write: (path, content) => __sandbox({ op: "write", path: String(path), content: String(content) }),
  edit: (path, old_text, new_text, replace_all = false) => __sandbox({ op: "edit", path: String(path), old_text: String(old_text), new_text: String(new_text), replace_all: Boolean(replace_all) }),
};
`;

export function createSandboxToolkit(options: SandboxToolkitOptions = {}): Capability {
  const connection = options.connection;
  const processes = new SandboxProcessRegistry();
  const maxOutputChars = options.maxOutputChars ?? OUTPUT_CHARS;
  const proxy = options.egressProxy;

  const sandbox = () => sandboxOrThrow(connection, options.setupHint);

  const runRaw = async (
    command: string,
    execOptions: { timeoutMs: number; stdin?: string },
  ): Promise<CommandResult> =>
    execCapped(
      sandbox(),
      command,
      { ...execOptions, maxChars: maxOutputChars },
      " Rerun with background:true or use process to monitor long commands.",
    );

  const egress = parseEgressList(options.egressAllowlist ?? "");
  const broker = options.vault;

  const secretSchema = Type.Object({
    handle: Type.String({ minLength: 1, maxLength: 64, description: "Vault handle (vault_list)" }),
    env: Type.String({
      minLength: 1,
      maxLength: 64,
      description: "Env var name, e.g. GITHUB_TOKEN",
    }),
  });

  type RunArgs = {
    command: string;
    cwd?: string;
    background?: boolean;
    yield_ms?: number;
    persist_session?: boolean;
    timeout_secs?: number;
    secrets?: { handle: string; env: string }[];
  };

  const secretsProblem = (args: RunArgs): string | undefined => {
    const secrets = args.secrets ?? [];
    if (!broker) return "The vault is not configured.";
    if (secrets.length > MAX_COMMAND_SECRETS) {
      return `At most ${MAX_COMMAND_SECRETS} secrets per command.`;
    }
    if (args.background) return "Secrets can't be passed to a background command.";
    const names = new Set<string>();
    for (const secret of secrets) {
      const problem = checkEnvName(secret.env);
      if (problem) return problem;
      if (names.has(secret.env)) return `${secret.env} is named twice.`;
      names.add(secret.env);
    }
    return undefined;
  };

  const usesOf = (args: RunArgs): IntendedUse[] =>
    (args.secrets ?? []).map((secret) => ({
      handle: secret.handle,
      tool: "exec",
      targetKind: "command",
      target: args.command,
    }));

  const allowedFor = (items: readonly VaultItemMeta[]): EgressEntry[] => [
    ...egress.entries,
    ...parseEgressList(items.flatMap((item) => item.allowedHosts)).entries,
  ];

  const hostAllowed = (host: string, allow: EgressEntry[]) =>
    allow.some((entry) => "host" in entry && entry.host === host);

  const shown = (allow: EgressEntry[]) => allow.map((e) => ("host" in e ? e.host : e.cidr));

  const intendedUses = async (
    args: RunArgs,
    conversation: number,
  ): Promise<IntendedUses | { refuse: string } | undefined> => {
    if (!args.secrets?.length) return undefined;
    const problem = secretsProblem(args);
    if (problem) return { refuse: problem };
    const listed = await broker!.list({ conversation, tool: "exec" });
    const items = args.secrets.flatMap(
      (secret) => listed.find((item) => item.handle === secret.handle) ?? [],
    );
    const allow = allowedFor(items);
    return {
      uses: usesOf(args),
      everyUse: !proxy,
      confine: () => {
        const stray = commandHosts(args.command).filter((host) => !hostAllowed(host, allow));
        if (stray.length === 0) return undefined;
        return {
          refuse: `This command names ${stray.join(", ")}, which its secrets may not reach. Allowed: ${shown(allow).join(", ") || "nothing"}.`,
          reason: `command names ${stray.join(", ")}`,
        };
      },
      card: { env: args.secrets.map((s) => s.env), hosts: shown(allow) },
    };
  };

  const runGate: GateHooks<RunArgs> = broker
    ? vaultGatePlan(broker, true, async (args: RunArgs, api) =>
        intendedUses(args, Number(api.conversationId)),
      )
    : {
        plan: async (args, _api, _context, toolAsks) =>
          args.secrets?.length
            ? { refuse: "The vault is not configured.", ask: false }
            : { ask: toolAsks },
      };

  const execTool = tool({
    name: "exec",
    label: "Ran a command",
    askLabel: "run a command",
    summary: "Run a shell command in the sandbox",
    vault: true,
    description:
      "Run a shell command in the sandbox; returns fenced stdout/stderr and the exit code. " +
      "Chain steps with && or ;. Set background:true (or yield_ms) for long builds or servers and inspect them with process. " +
      "Set persist_session:true to keep cwd and exported env vars across calls." +
      (broker
        ? " For an API key, pass secrets: [{handle, env}] with a vault handle that allows exec; " +
          (proxy
            ? "the sandbox receives only a placeholder token and the host proxy injects the real credential for allowed hosts. "
            : 'the value arrives in that env var (use "$GITHUB_TOKEN", never echo it), the owner approves each such call, ') +
          "and the command can reach only the item's hosts. " +
          VAULT_RULE
        : "") +
      (egress.entries.length > 0
        ? " Commands can only connect to the owner's allowlist: " +
          egress.entries.map((e) => ("host" in e ? e.host : e.cidr)).join(", ") +
          "."
        : ""),
    parameters: Type.Object({
      command: Type.String({ minLength: 1, maxLength: 20_000 }),
      cwd: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
      background: Type.Optional(Type.Boolean()),
      yield_ms: Type.Optional(Type.Integer({ minimum: 100, maximum: 120_000 })),
      persist_session: Type.Optional(Type.Boolean()),
      timeout_secs: Type.Optional(Type.Integer({ minimum: 1, maximum: 600 })),
      ...(broker
        ? {
            secrets: Type.Optional(
              Type.Array(secretSchema, { minItems: 1, maxItems: MAX_COMMAND_SECRETS }),
            ),
          }
        : {}),
    }),
    replay: "unsafe",
    gate: runGate as GateHooks<never>,
    execute: async (raw, api, context): Promise<ToolExecutionResult> => {
      const args = raw as RunArgs;
      const timeoutSecs = args.timeout_secs ?? options.defaultTimeoutSecs ?? 120;
      const timeoutMs = timeoutSecs * 1000;
      const shape = (command: string) => {
        if (args.persist_session) {
          const sessionId = String(api.conversationId ?? "default");
          return sessionSnapshotCommand(sessionId, command, args.cwd);
        }
        return args.cwd ? `cd -- ${shQuote(args.cwd)} && ${command}` : command;
      };
      try {
        if (args.background && egress.entries.length === 0 && !args.secrets?.length) {
          const task = await processes.spawn(sandbox(), args.command, {
            ...(args.cwd ? { cwd: args.cwd } : {}),
          });
          return {
            output: [
              {
                type: "text",
                text: `Started background task ${task.taskId} (pid ${task.pid}). Log: ${task.logPath}. Use process(action: "wait" | "read" | "kill", task_id: "${task.taskId}") to follow it.`,
              },
            ],
            details: {
              taskId: task.taskId,
              pid: task.pid,
              logPath: task.logPath,
              status: "running",
            },
          };
        }

        if (args.yield_ms !== undefined && egress.entries.length === 0 && !args.secrets?.length) {
          const task = await processes.spawn(sandbox(), args.command, {
            ...(args.cwd ? { cwd: args.cwd } : {}),
          });
          const snap = await processes.wait(sandbox(), task.taskId, {
            waitFor: "exit",
            fromOffset: 0,
            timeoutMs: args.yield_ms,
          });
          if (snap.status === "running") {
            return {
              output: [
                {
                  type: "text",
                  text: [
                    `Still running as ${task.taskId} (pid ${task.pid}, offset ${snap.nextOffset}). Log: ${snap.logPath}.`,
                    ...(snap.output ? [fenceOutput(snap.output)] : []),
                  ].join("\n"),
                },
              ],
              details: {
                taskId: task.taskId,
                pid: task.pid,
                logPath: snap.logPath,
                offset: snap.nextOffset,
                status: "running",
              },
            };
          }
          const exitCode = snap.exitCode ?? 0;
          const note = annotateExit(exitCode, args.command);
          const body = fenceOutput(snap.output);
          if (!note.benign) {
            return {
              output: [
                {
                  type: "text",
                  text: `${note.note ?? `exit ${exitCode}`}\n${body}`.trim(),
                },
              ],
              isError: true,
              details: { exitCode, logPath: snap.logPath },
            };
          }
          return {
            output: [{ type: "text", text: note.note ? `${note.note}\n${body}`.trim() : body }],
            details: { exitCode, logPath: snap.logPath },
          };
        }

        const run = (allow: EgressEntry[] | undefined, secretEnv?: string[], stdin?: string) => {
          const shaped = shape(args.command);
          return runRaw(
            allow
              ? confinedCommand({
                  command: shaped,
                  allow,
                  secretEnv,
                  timeoutSecs,
                  detached: args.background,
                })
              : shaped,
            {
              timeoutMs,
              ...(stdin !== undefined ? { stdin } : {}),
            },
          );
        };

        let result: CommandResult;
        if (args.secrets?.length) {
          const problem = secretsProblem(args);
          if (problem) return fail(problem);
          const env = args.secrets.map((s) => s.env);
          result = await vaultUseAllFromSink(
            broker!,
            api,
            context,
            usesOf(args),
            ["value"],
            async (values, items) => {
              const lines = values.map((value) => value.value!.reveal());
              if (lines.some((line) => /[\r\n\0]/.test(line))) {
                throw new Error("A multi-line secret can't be passed as an env var.");
              }
              if (proxy) {
                const boundIds: string[] = [];
                const envExports: string[] = [
                  `export HTTP_PROXY=${shQuote(proxy.url)}`,
                  `export HTTPS_PROXY=${shQuote(proxy.url)}`,
                  `export http_proxy=${shQuote(proxy.url)}`,
                  `export https_proxy=${shQuote(proxy.url)}`,
                ];
                try {
                  for (let i = 0; i < env.length; i++) {
                    const item = items[i];
                    const hosts = item?.allowedHosts ?? [];
                    const bound = proxy.bindSecret({
                      secret: lines[i]!,
                      hosts,
                    });
                    boundIds.push(bound.id);
                    envExports.push(`export ${env[i]!}=${shQuote(bound.placeholder)}`);
                  }
                  return await runRaw(`${envExports.join("\n")}\n${shape(args.command)}`, {
                    timeoutMs,
                  });
                } finally {
                  for (const id of boundIds) proxy.revoke(id);
                }
              }
              return run(allowedFor(items), env, `${lines.join("\n")}\n`);
            },
          );
        } else {
          result = await run(egress.entries.length > 0 ? egress.entries : undefined);
        }
        const exit = exitSentinel(result.exitCode, CONFINED_EXITS);
        if (exit === "confineUnavailable") {
          return fail(
            `The sandbox VM can't confine commands (it needs systemd and passwordless sudo):\n${result.output}`,
          );
        }
        if (exit === "secretsMissing" && args.secrets?.length) {
          return fail("The secrets did not reach the command. Nothing ran.");
        }
        if (exit !== "ok") {
          const note = annotateExit(result.exitCode, args.command);
          const body = fenceOutput(result.output);
          if (note.benign) {
            return {
              output: [{ type: "text", text: `${note.note}\n${body}`.trim() }],
              details: { exitCode: result.exitCode },
            };
          }
          return {
            output: [
              {
                type: "text",
                text: `${note.note ?? `exit ${result.exitCode}`}\n${body}`.trim(),
              },
            ],
            isError: true,
            details: { exitCode: result.exitCode },
          };
        }
        return {
          output: [{ type: "text", text: fenceOutput(result.output) }],
          details: { exitCode: result.exitCode },
        };
      } catch (error) {
        return fail(error instanceof VaultError ? safeMessage(error) : message(error));
      }
    },
  });

  const processTool = tool({
    name: "process",
    label: "Managed a background process",
    askLabel: "manage a background process",
    summary: "Read, wait for, list, or stop background sandbox tasks",
    description:
      "Manage background tasks started with exec(background:true or yield_ms). " +
      "Use action:'read' with from_offset to read only new bytes, action:'wait' with wait_for:'next_write'|'exit' instead of sleep loops, action:'list' to inspect tasks, or action:'kill' by task_id or port.",
    parameters: Type.Object({
      action: Type.Union([
        Type.Literal("read"),
        Type.Literal("wait"),
        Type.Literal("kill"),
        Type.Literal("list"),
      ]),
      task_id: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
      from_offset: Type.Optional(Type.Integer({ minimum: 0 })),
      wait_for: Type.Optional(
        Type.Union([Type.Literal("now"), Type.Literal("next_write"), Type.Literal("exit")]),
      ),
      timeout_ms: Type.Optional(Type.Integer({ minimum: 100, maximum: 300_000 })),
      port: Type.Optional(Type.Integer({ minimum: 1, maximum: 65_535 })),
    }),
    replay: "unsafe",
    execute: async (args) => {
      try {
        const conn = sandbox();
        if (args.action === "list") {
          const items = processes.list();
          if (items.length === 0)
            return { output: [{ type: "text", text: "No background tasks." }] };
          const lines: string[] = [];
          for (const item of items) {
            const current = await processes.probe(conn, item.taskId);
            lines.push(
              `${current.taskId}  ${current.status}${current.exitCode !== undefined ? `(${current.exitCode})` : ""}  pid=${current.pid}  log=${current.logPath}  ${current.command.slice(0, 80)}`,
            );
          }
          return { output: [{ type: "text", text: lines.join("\n") }] };
        }
        if (args.action === "kill") {
          const text = await processes.kill(conn, {
            ...(args.task_id ? { taskId: args.task_id } : {}),
            ...(args.port !== undefined ? { port: args.port } : {}),
          });
          return { output: [{ type: "text", text }] };
        }
        if (!args.task_id) return fail("task_id is required for read and wait.");
        const snap =
          args.action === "read"
            ? await processes.readFromOffset(
                conn,
                args.task_id,
                args.from_offset ?? 0,
                maxOutputChars,
              )
            : await processes.wait(conn, args.task_id, {
                waitFor: args.wait_for ?? "exit",
                fromOffset: args.from_offset ?? 0,
                ...(args.timeout_ms !== undefined ? { timeoutMs: args.timeout_ms } : {}),
              });
        const header = `${snap.taskId} ${snap.status}${snap.exitCode !== undefined ? ` (exit ${snap.exitCode})` : ""} [offset ${snap.offset}→${snap.nextOffset}, log ${snap.logPath}]`;
        const text = snap.output ? `${header}\n${fenceOutput(snap.output)}` : header;
        return {
          output: [{ type: "text", text }],
          details: {
            taskId: snap.taskId,
            status: snap.status,
            ...(snap.exitCode !== undefined ? { exitCode: snap.exitCode } : {}),
            offset: snap.offset,
            nextOffset: snap.nextOffset,
            logPath: snap.logPath,
          },
        };
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  const readFile = tool({
    name: "read_file",
    label: "Read a file",
    askLabel: "read a file",
    summary: "Read a file or line slice from the sandbox",
    policy: { readOnly: true },
    description:
      "Read a file from the sandbox. Binary-safe; non-UTF-8 bytes are described, not corrupted. " +
      "Pass offset (1-based line) and limit to read slices of long files.",
    parameters: Type.Object({
      path: Type.String({ minLength: 1, maxLength: 4096 }),
      offset: Type.Optional(Type.Integer({ minimum: 1 })),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: DEFAULT_READ_LINES })),
      max_bytes: Type.Optional(Type.Integer({ minimum: 1, maximum: DEFAULT_FILE_BYTES })),
    }),
    replay: "safe",
    execute: async (args) => {
      try {
        const file = await sandbox().readFile(args.path, { maxBytes: args.max_bytes ?? 200_000 });
        const text = utf8TextOf(file);
        if (text === undefined) {
          return {
            output: [
              {
                type: "text",
                text: `[binary file, ${file.size} bytes] — inspect with exec (file, hexdump -C | head)`,
              },
            ],
            details: { truncated: file.truncated },
          };
        }
        const sliced =
          args.offset !== undefined || args.limit !== undefined || text.length > maxOutputChars
            ? windowOf(
                text,
                args.offset ?? 1,
                args.limit ?? DEFAULT_READ_LINES,
                file.truncated,
                maxOutputChars,
              )
            : text;
        return {
          output: [{ type: "text", text: sliced }],
          details: { truncated: file.truncated },
        };
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  const editFile = tool({
    name: "edit_file",
    label: "Edited a file",
    askLabel: "edit a file",
    summary: "Replace exact text in a sandbox file",
    description:
      "Replace old_text with new_text in a sandbox file. old_text must match exactly and uniquely unless replace_all is true. Returns a unified diff.",
    parameters: Type.Object({
      path: Type.String({ minLength: 1, maxLength: 4096 }),
      old_text: Type.String({ minLength: 1, maxLength: 200_000 }),
      new_text: Type.String({ maxLength: 200_000 }),
      replace_all: Type.Optional(Type.Boolean()),
    }),
    replay: "unsafe",
    execute: async (args) => {
      try {
        return await applyTextEdit(sandbox(), args.path, args.path, args);
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  const writeFile = tool({
    name: "write_file",
    label: "Wrote a file",
    askLabel: "write a file",
    summary: "Write a file in the sandbox",
    description:
      "Create or overwrite a file in the sandbox with UTF-8 content (making parent folders as needed). " +
      "Written atomically via temp name then rename. For partial edits, prefer edit_file.",
    parameters: Type.Object({
      path: Type.String({ minLength: 1, maxLength: 4096 }),
      content: Type.String({ maxLength: 500_000 }),
    }),
    replay: "unsafe",
    execute: async (args) => {
      try {
        const conn = sandbox();
        const parent = posix.dirname(args.path);
        if (parent && parent !== "." && parent !== "/") {
          await conn.exec(`mkdir -p -- ${shQuote(parent)}`, { timeoutMs: 15_000, maxBytes: 1024 });
        }
        await conn.writeFile(args.path, args.content);
        return { output: [{ type: "text", text: `Wrote ${args.path}` }] };
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  const codemode = tool({
    name: "codemode",
    label: "Ran a script",
    askLabel: "run a script",
    summary: "Run a QuickJS orchestration script with sandbox helpers",
    description:
      "Execute an async JavaScript snippet in an isolated in-process QuickJS sandbox with `sandbox.exec`, `sandbox.read`, `sandbox.write`, and `sandbox.edit`. " +
      "Use to chain multiple file/shell/JSON steps in one turn and return only the distilled result.",
    parameters: Type.Object({
      code: Type.String({ minLength: 1, maxLength: 20_000 }),
    }),
    replay: "unsafe",
    execute: async (args) => {
      try {
        const conn = sandbox();
        const { CodemodeSandbox } = await import("@earendil-works/pi-codemode");
        let calls = 0;
        const vm = new CodemodeSandbox({
          timeoutMs: CODEMODE_TIMEOUT_MS,
          memoryLimitBytes: 64 * 1024 * 1024,
          globals: [
            {
              name: "__sandbox",
              execute: async (rawCall) => {
                if (++calls > CODEMODE_MAX_CALLS) {
                  throw new Error(`Script exceeded ${CODEMODE_MAX_CALLS} sandbox calls.`);
                }
                const call = rawCall as
                  | { op: "exec"; command: string; cwd: string | null }
                  | { op: "read"; path: string; offset: number; limit: number }
                  | { op: "write"; path: string; content: string }
                  | {
                      op: "edit";
                      path: string;
                      old_text: string;
                      new_text: string;
                      replace_all: boolean;
                    };
                if (call.op === "exec") {
                  const cmd = call.cwd
                    ? `cd -- ${shQuote(call.cwd)} && ${call.command}`
                    : call.command;
                  const res = await runRaw(cmd, { timeoutMs: CODEMODE_TIMEOUT_MS });
                  return { exitCode: res.exitCode, output: res.output };
                }
                if (call.op === "read") {
                  const file = await conn.readFile(call.path, { maxBytes: 200_000 });
                  const text = utf8TextOf(file);
                  if (text === undefined) return `[binary file, ${file.size} bytes]`;
                  return windowOf(text, call.offset, call.limit, file.truncated, maxOutputChars);
                }
                if (call.op === "write") {
                  await conn.writeFile(call.path, call.content);
                  return `Wrote ${call.path}`;
                }
                const res = await applyTextEdit(conn, call.path, call.path, call);
                if (res.isError) {
                  throw new Error(
                    (res.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join(""),
                  );
                }
                return (res.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
              },
            },
          ],
        });
        let result;
        try {
          result = await vm.execute(`${CODEMODE_PRELUDE}\n${args.code}`);
        } finally {
          await vm.close();
        }
        const printed = result.output
          .flatMap((item) => (item.type === "text" ? [item.text] : []))
          .join("\n");
        if (!result.ok) {
          return fail(`Script failed (${result.error.kind}): ${result.error.message}`);
        }
        const parts: string[] = [];
        if (result.value !== undefined) {
          parts.push(
            typeof result.value === "string" ? result.value : JSON.stringify(result.value),
          );
        }
        if (printed) parts.push(printed);
        return { output: [{ type: "text", text: parts.join("\n") || "done" }] };
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  return defineToolkit({
    id: "sandbox",
    name: "Sandbox",
    description: "Shell, background processes, files, and QuickJS scripting in the sandbox",
    tools: [execTool, processTool, readFile, editFile, writeFile, codemode],
    setupHint:
      egress.invalid.length > 0
        ? `The sandbox outbound allowlist has entries that aren't hosts, IPs or CIDRs: ${egress.invalid.join(", ")}. Change it in Settings → Features (or SANDBOX_EGRESS_ALLOWLIST).`
        : sandboxHint(connection, options.setupHint),
  });
}
