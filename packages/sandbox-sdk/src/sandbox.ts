import type { Duplex } from "node:stream";
import {
  createSandboxConnection,
  shQuote,
  type PtyStream,
  type SandboxConnection,
  type SandboxConnectionOptions,
  type SandboxMachine,
} from "@tiny-agents/sandbox";
import { asSandboxError, SandboxError } from "./errors";
import { files, type Files } from "./files";
import { checkWorkdir, resolver } from "./paths";
import { runCommand, shell, type RunOptions, type RunResult, type Shell } from "./run";

export interface SandboxOptions {
  workdir?: string;
}

export interface TerminalOptions {
  cols: number;
  rows: number;
  cwd?: string;
  command?: string;
}

export interface Sandbox {
  readonly connection: SandboxConnection;
  readonly workdir: string | undefined;
  run(command: string, options?: RunOptions): Promise<RunResult>;
  readonly $: Shell;
  readonly files: Files;
  forward(port: number): Promise<Duplex>;
  terminal(options: TerminalOptions): Promise<PtyStream>;
  close(): void;
}

const LOGIN_SHELL = 'exec "${SHELL:-/bin/sh}" -l';

function build(connection: SandboxConnection, options: SandboxOptions, owned: boolean): Sandbox {
  const workdir = checkWorkdir(options.workdir);
  const resolve = resolver(workdir);
  let closed = false;
  const alive = () => {
    if (closed) throw new SandboxError("closed", "This sandbox was closed.");
  };
  const cwdOf = (cwd: string | undefined) => (cwd === undefined ? workdir : resolve(cwd));
  const run = async (command: string, runOptions: RunOptions = {}) => {
    alive();
    return runCommand(connection, command, cwdOf(runOptions.cwd), runOptions);
  };
  return {
    connection,
    workdir,
    run,
    $: shell(run),
    files: files(connection, resolve, alive),

    async forward(port) {
      alive();
      if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new SandboxError("invalid_argument", `Not a port number: ${port}`);
      }
      try {
        return await connection.forward(port);
      } catch (error) {
        throw asSandboxError(error);
      }
    },

    async terminal(terminal) {
      alive();
      const cwd = cwdOf(terminal.cwd);
      const command = terminal.command ?? LOGIN_SHELL;
      const line = cwd === undefined ? command : `cd -- ${shQuote(cwd)} && ${command}`;
      try {
        return await connection.pty(line, {
          term: "xterm-256color",
          cols: terminal.cols,
          rows: terminal.rows,
        });
      } catch (error) {
        throw asSandboxError(error);
      }
    },

    close() {
      if (closed) return;
      closed = true;
      if (owned) connection.close();
    },
  };
}

export function sandbox(connection: SandboxConnection, options: SandboxOptions = {}): Sandbox {
  return build(connection, options, false);
}

export function createSandbox(
  machine: SandboxMachine,
  options: SandboxOptions & SandboxConnectionOptions = {},
): Sandbox {
  const { workdir, ...connectionOptions } = options;
  return build(
    createSandboxConnection(machine, connectionOptions),
    workdir === undefined ? {} : { workdir },
    true,
  );
}
