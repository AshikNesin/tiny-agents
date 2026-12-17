import type { SandboxConnection, SandboxExecResult } from "@tiny-agents/sandbox";

interface SandboxReply {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
}

type Answer = SandboxReply | ((command: string) => SandboxReply | Promise<SandboxReply>);

export interface ExecCall {
  command: string;
  stdin?: string;
}

export function fakeSandbox() {
  const calls: ExecCall[] = [];
  const rules: Array<{ pattern: RegExp; answer: Answer }> = [];
  const connection = {
    host: "sandbox.test",
    async exec(command: string, options?: { stdin?: string | Uint8Array }) {
      calls.push({
        command,
        ...(typeof options?.stdin === "string" ? { stdin: options.stdin } : {}),
      });
      const rule = rules.find((one) => one.pattern.test(command));
      const answer = rule ? rule.answer : {};
      const reply = typeof answer === "function" ? await answer(command) : answer;
      return {
        stdout: Buffer.from(reply.stdout ?? ""),
        stderr: reply.stderr ?? "",
        exitCode: reply.exitCode ?? 0,
        truncated: false,
      } satisfies SandboxExecResult;
    },
    async readFile() {
      return { bytes: Buffer.from(""), size: 0, truncated: false };
    },
    async writeFile() {},
    pty: () => Promise.reject(new Error("no pty in the fake sandbox")),
    forward: () => Promise.reject(new Error("no forwarding in the fake sandbox")),
    close() {},
  } as unknown as SandboxConnection;
  return {
    connection,
    calls,
    on(pattern: RegExp, answer: Answer) {
      rules.unshift({ pattern, answer });
    },
    ran(pattern: RegExp): ExecCall[] {
      return calls.filter((call) => pattern.test(call.command));
    },
  };
}

export type FakeSandbox = ReturnType<typeof fakeSandbox>;

export const PREPARE = /git clone/;
export const SETUP = /if \[ -f \.agents\/setup \]/;
export const PROBE = /for f in \.agents\/check/;
export const CHECK = /\.check\.log/;
export const COMMIT = /git add -A/;
export const PUSH = /git push/;
export const PULL_CREATE = /gh pr create/;

export function shopRepo(sandbox: FakeSandbox, pull: string): void {
  sandbox.on(PREPARE, (command) => {
    const id = /\.runs\/([a-z0-9]+)"/.exec(command)?.[1];
    return { stdout: `base=main\ndir=/home/owner/Code/.runs/${id}\n` };
  });
  sandbox.on(SETUP, { stdout: "setup: pnpm install\n" });
  sandbox.on(PROBE, {
    stdout: 'has pnpm-lock.yaml\n---\n{"scripts":{"verify":"vitest run","test":"vitest"}}\n',
  });
  sandbox.on(CHECK, { stdout: "✓ cart.test.ts (3 tests)\n" });
  sandbox.on(COMMIT, { stdout: "ahead=1\n" });
  sandbox.on(/gh pr list/, { stdout: "\n" });
  sandbox.on(PULL_CREATE, { stdout: `${pull}\n` });
}
