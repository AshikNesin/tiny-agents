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
import { exitSentinel, shQuote, type SandboxConnection } from "@tiny-agents/sandbox";
import { errorText as message } from "../tool-text";
import {
  execCapped,
  fail,
  sandboxHint,
  sandboxOrThrow,
  utf8TextOf,
  type CommandResult,
} from "./sandbox-io";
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
}

export function createSandboxToolkit(options: SandboxToolkitOptions = {}): Capability {
  const connection = options.connection;

  const sandbox = () => sandboxOrThrow(connection, options.setupHint);

  const exec = async (
    command: string,
    execOptions: { timeoutMs: number; stdin?: string },
  ): Promise<CommandResult> =>
    execCapped(
      sandbox(),
      command,
      execOptions,
      " Rerun with detached:true if it must keep running.",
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
    detached?: boolean;
    timeout_secs?: number;
    secrets?: { handle: string; env: string }[];
  };

  const secretsProblem = (args: RunArgs): string | undefined => {
    const secrets = args.secrets ?? [];
    if (!broker) return "The vault is not configured.";
    if (secrets.length > MAX_COMMAND_SECRETS) {
      return `At most ${MAX_COMMAND_SECRETS} secrets per command.`;
    }
    if (args.detached) return "Secrets can't be passed to a detached command.";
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
      tool: "run_command",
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
    const listed = await broker!.list({ conversation, tool: "run_command" });
    const items = args.secrets.flatMap(
      (secret) => listed.find((item) => item.handle === secret.handle) ?? [],
    );
    const allow = allowedFor(items);
    return {
      uses: usesOf(args),
      everyUse: true,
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

  const runCommand = tool({
    name: "run_command",
    label: "Ran a command",
    askLabel: "run a command",
    summary: "Run a shell command on the sandbox VM",
    vault: true,
    description:
      "Run a shell command on the sandbox VM; returns stdout, stderr and the exit code. " +
      "Chain steps with && or ;. detached:true keeps long builds or servers running after the call." +
      (broker
        ? " For an API key, pass secrets: [{handle, env}] with a vault handle that allows run_command; " +
          'the value arrives in that env var (use "$GITHUB_TOKEN", never echo it), the owner approves each such call, ' +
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
      detached: Type.Optional(Type.Boolean()),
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
    execute: async (raw, api, context) => {
      const args = raw as RunArgs;
      const timeoutSecs = args.timeout_secs ?? options.defaultTimeoutSecs ?? 120;
      const timeoutMs = timeoutSecs * 1000;
      const detached = (command: string) =>
        `setsid nohup sh -c ${shQuote(command)} > /tmp/ta-detached-$$.log 2>&1 < /dev/null & printf '%s' "$!"`;
      const run = (allow: EgressEntry[] | undefined, secretEnv?: string[], stdin?: string) => {
        const shaped = args.detached && !allow ? detached(args.command) : args.command;
        return exec(
          allow
            ? confinedCommand({
                command: shaped,
                allow,
                secretEnv,
                timeoutSecs,
                detached: args.detached,
              })
            : shaped,
          {
            timeoutMs,
            ...(stdin !== undefined ? { stdin } : {}),
          },
        );
      };
      try {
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
          return {
            output: [{ type: "text", text: `exit ${result.exitCode}\n${result.output}` }],
            isError: true,
            details: { exitCode: result.exitCode },
          };
        }
        return {
          output: [{ type: "text", text: result.output }],
          details: { exitCode: result.exitCode },
        };
      } catch (error) {
        return fail(error instanceof VaultError ? safeMessage(error) : message(error));
      }
    },
  });

  const readFile = tool({
    name: "read_file",
    label: "Read a file",
    askLabel: "read a file",
    summary: "Read a file from the sandbox VM",
    policy: { readOnly: true },
    description:
      "Read a file from the sandbox VM. Binary-safe; non-UTF-8 bytes are described, not corrupted. " +
      "Use max_bytes to cap huge files.",
    parameters: Type.Object({
      path: Type.String({ minLength: 1, maxLength: 4096 }),
      max_bytes: Type.Optional(Type.Integer({ minimum: 1, maximum: 1_000_000 })),
    }),
    replay: "safe",
    execute: async (args) => {
      try {
        const file = await sandbox().readFile(args.path, { maxBytes: args.max_bytes ?? 200_000 });
        return {
          output: [
            {
              type: "text",
              text:
                utf8TextOf(file) ??
                `[binary file, ${file.size} bytes] — inspect with run_command (file, hexdump -C | head)`,
            },
          ],
          details: { truncated: file.truncated },
        };
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  const writeFile = tool({
    name: "write_file",
    label: "Wrote a file",
    askLabel: "write a file",
    summary: "Write a file on the sandbox VM",
    description:
      "Create or overwrite a file on the sandbox VM with UTF-8 content. Written to a temp name " +
      "then renamed, so a crash mid-write never leaves a half file.",
    parameters: Type.Object({
      path: Type.String({ minLength: 1, maxLength: 4096 }),
      content: Type.String({ maxLength: 500_000 }),
    }),
    replay: "unsafe",
    execute: async (args) => {
      try {
        await sandbox().writeFile(args.path, args.content);
        return { output: [{ type: "text", text: `Wrote ${args.path}` }] };
      } catch (error) {
        return fail(message(error));
      }
    },
  });

  return defineToolkit({
    id: "sandbox",
    name: "Sandbox",
    description: "Keyless shell and files on the sandbox VM over Tailscale SSH",
    tools: [runCommand, readFile, writeFile],
    setupHint:
      egress.invalid.length > 0
        ? `The sandbox outbound allowlist has entries that aren't hosts, IPs or CIDRs: ${egress.invalid.join(", ")}. Change it in Settings → Features (or SANDBOX_EGRESS_ALLOWLIST).`
        : sandboxHint(connection, options.setupHint),
  });
}
