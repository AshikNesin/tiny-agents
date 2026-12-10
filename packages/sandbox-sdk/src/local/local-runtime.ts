import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  realpathSync,
  closeSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { Duplex } from "node:stream";
import { SandboxTimeoutError } from "../ssh/connection";
import type {
  SandboxConnection,
  SandboxExecOptions,
  SandboxExecResult,
  SandboxFile,
} from "../ssh/sandbox-connection";

export type WorkspaceAccess = "rw" | "ro" | "none";

export type LocalIsolationKind = "bwrap" | "seatbelt" | "process";

export interface LocalSandboxOptions {
  workspaceDir: string;
  workspaceAccess?: WorkspaceAccess;
  egressProxyUrl?: string;
  isolation?: LocalIsolationKind | "auto";
  pathEnv?: string;
}

export interface LocalSandboxExplanation {
  kind: "local";
  isolation: LocalIsolationKind;
  workspaceDir: string;
  scratchDir: string;
  workspaceAccess: WorkspaceAccess;
  egressProxyUrl?: string;
}

export interface LocalSandboxConnection extends SandboxConnection {
  explain(): LocalSandboxExplanation;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;
const DEFAULT_READ_BYTES = 200_000;

function commandExists(name: string): boolean {
  const result = spawnSync("sh", ["-c", `command -v ${name}`], { stdio: "ignore" });
  return result.status === 0;
}

export function detectLocalIsolation(): "bwrap" | "seatbelt" | null {
  if (process.platform === "linux" && commandExists("bwrap")) {
    const probe = spawnSync(
      "bwrap",
      ["--ro-bind", "/", "/", "--proc", "/proc", "--dev", "/dev", "true"],
      {
        stdio: "ignore",
      },
    );
    if (probe.status === 0) return "bwrap";
  }
  if (process.platform === "darwin" && commandExists("sandbox-exec")) {
    return "seatbelt";
  }
  return null;
}

function resolveIsolation(requested: LocalIsolationKind | "auto" = "auto"): LocalIsolationKind {
  if (requested !== "auto") return requested;
  const detected = detectLocalIsolation();
  if (!detected) {
    throw new Error(
      "No OS sandbox isolation available (requires bubblewrap 'bwrap' on Linux or 'sandbox-exec' on macOS). Pass isolation: 'process' explicitly only for unisolated dev/test use.",
    );
  }
  return detected;
}

function isWithin(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep);
}

function realOrNearest(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  if (parent === path) return path;
  return join(realOrNearest(parent), basename(path));
}

function seatbeltProfile(
  workspaceDir: string,
  scratchDir: string,
  access: WorkspaceAccess,
): string {
  const lines = [
    "(version 1)",
    "(allow default)",
    "(deny file-write*)",
    `(allow file-write* (subpath "${scratchDir}"))`,
    '(allow file-write* (subpath "/tmp"))',
    '(allow file-write* (subpath "/private/tmp"))',
    '(allow file-write* (literal "/dev/null"))',
  ];
  if (access === "rw") {
    lines.push(`(allow file-write* (subpath "${workspaceDir}"))`);
  }
  return lines.join("\n");
}

function buildSpawnSpec(
  isolation: LocalIsolationKind,
  command: string,
  workspaceDir: string,
  scratchDir: string,
  access: WorkspaceAccess,
): { bin: string; args: string[]; cwd: string } {
  const cwd = access === "none" ? scratchDir : workspaceDir;
  if (isolation === "bwrap") {
    const args = [
      "--unshare-pid",
      "--die-with-parent",
      "--ro-bind",
      "/",
      "/",
      "--proc",
      "/proc",
      "--dev",
      "/dev",
      "--tmpfs",
      "/tmp",
      "--bind",
      scratchDir,
      scratchDir,
    ];
    if (access === "rw") {
      args.push("--bind", workspaceDir, workspaceDir);
    } else if (access === "ro") {
      args.push("--ro-bind", workspaceDir, workspaceDir);
    } else if (existsSync(workspaceDir)) {
      args.push("--tmpfs", workspaceDir);
    }
    args.push("--chdir", cwd, "--", "bash", "-c", command);
    return { bin: "bwrap", args, cwd };
  }
  if (isolation === "seatbelt") {
    return {
      bin: "sandbox-exec",
      args: ["-p", seatbeltProfile(workspaceDir, scratchDir, access), "bash", "-c", command],
      cwd,
    };
  }
  return { bin: "bash", args: ["-c", command], cwd };
}

export function createLocalSandboxConnection(options: LocalSandboxOptions): LocalSandboxConnection {
  const workspaceDir = resolve(options.workspaceDir);
  const workspaceAccess = options.workspaceAccess ?? "rw";
  const scratchDir = mkdtempSync(join(tmpdir(), "ta-scratch-"));
  const isolation = resolveIsolation(options.isolation);
  let closed = false;

  if (workspaceAccess !== "none") {
    mkdirSync(workspaceDir, { recursive: true });
  }

  const realScratch = realpathSync(scratchDir);
  const realWorkspace = existsSync(workspaceDir) ? realpathSync(workspaceDir) : workspaceDir;

  const assertOpen = () => {
    if (closed) throw new Error("The local sandbox connection is closed.");
  };

  const resolveFilePath = (target: string, forWrite: boolean): string => {
    const full = isAbsolute(target) ? resolve(target) : resolve(workspaceDir, target);
    const resolved = realOrNearest(full);
    const inScratch = isWithin(realScratch, resolved);
    const inWorkspace = isWithin(realWorkspace, resolved);
    if (workspaceAccess === "none" && inWorkspace) {
      throw new Error("Workspace access is disabled for this session.");
    }
    if (!inScratch && !inWorkspace) {
      throw new Error(`Path ${target} is outside the sandbox workspace and scratch directories.`);
    }
    if (forWrite && workspaceAccess === "ro" && inWorkspace) {
      throw new Error(`Workspace is read-only; cannot write ${target}.`);
    }
    return resolved;
  };

  return {
    host: `local:${isolation}`,

    explain() {
      return {
        kind: "local",
        isolation,
        workspaceDir,
        scratchDir,
        workspaceAccess,
        ...(options.egressProxyUrl ? { egressProxyUrl: options.egressProxyUrl } : {}),
      };
    },

    async exec(command: string, execOptions: SandboxExecOptions = {}): Promise<SandboxExecResult> {
      assertOpen();
      const timeoutMs = execOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const maxBytes = execOptions.maxBytes ?? DEFAULT_MAX_BYTES;
      const spec = buildSpawnSpec(isolation, command, workspaceDir, scratchDir, workspaceAccess);
      const env: NodeJS.ProcessEnv = {
        PATH: options.pathEnv ?? "/usr/local/bin:/usr/bin:/bin",
        HOME: scratchDir,
        TMPDIR: scratchDir,
        TA_WORKSPACE: workspaceDir,
        TA_SCRATCH: scratchDir,
        ...(options.egressProxyUrl
          ? {
              HTTP_PROXY: options.egressProxyUrl,
              HTTPS_PROXY: options.egressProxyUrl,
              http_proxy: options.egressProxyUrl,
              https_proxy: options.egressProxyUrl,
              NO_PROXY: "localhost,127.0.0.1",
            }
          : {}),
      };

      return new Promise<SandboxExecResult>((resolvePromise, rejectPromise) => {
        const child = spawn(spec.bin, spec.args, {
          cwd: spec.cwd,
          env,
          stdio: ["pipe", "pipe", "pipe"],
        });
        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        let stdoutLen = 0;
        let stderrLen = 0;
        let truncated = false;
        let settled = false;
        let exitGrace: ReturnType<typeof setTimeout> | undefined;

        const finish = (fn: () => void) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          clearTimeout(exitGrace);
          execOptions.signal?.removeEventListener("abort", onAbort);
          fn();
        };

        const onAbort = () => {
          child.kill("SIGKILL");
          finish(() => rejectPromise(new Error("Command aborted.")));
        };
        if (execOptions.signal?.aborted) {
          onAbort();
          return;
        }
        execOptions.signal?.addEventListener("abort", onAbort, { once: true });

        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          finish(() => rejectPromise(new SandboxTimeoutError(timeoutMs)));
        }, timeoutMs);

        child.stdout.on("data", (chunk: Buffer) => {
          if (stdoutLen < maxBytes) {
            const take = Math.min(chunk.length, maxBytes - stdoutLen);
            stdoutChunks.push(take === chunk.length ? chunk : chunk.subarray(0, take));
            stdoutLen += take;
            if (take < chunk.length) truncated = true;
          } else {
            truncated = true;
          }
        });

        child.stderr.on("data", (chunk: Buffer) => {
          if (stderrLen < maxBytes) {
            const take = Math.min(chunk.length, maxBytes - stderrLen);
            stderrChunks.push(take === chunk.length ? chunk : chunk.subarray(0, take));
            stderrLen += take;
            if (take < chunk.length) truncated = true;
          } else {
            truncated = true;
          }
        });

        const resolveExit = (code: number | null, signal: NodeJS.Signals | null) => {
          const exitCode =
            code !== null ? code : signal === "SIGKILL" ? 137 : signal === "SIGTERM" ? 143 : 1;
          finish(() =>
            resolvePromise({
              stdout: Buffer.concat(stdoutChunks),
              stderr: Buffer.concat(stderrChunks).toString("utf8"),
              exitCode,
              truncated,
            }),
          );
        };

        child.on("error", (error) => finish(() => rejectPromise(error)));
        child.on("exit", (code, signal) => {
          exitGrace = setTimeout(() => resolveExit(code, signal), 50);
        });
        child.on("close", (code, signal) => resolveExit(code, signal));

        if (execOptions.stdin !== undefined) {
          child.stdin.write(execOptions.stdin);
        }
        child.stdin.end();
      });
    },

    async pty() {
      assertOpen();
      throw new Error("Interactive PTY is not supported on the local sandbox runtime.");
    },

    async readFile(path: string, readOptions?: { maxBytes?: number }): Promise<SandboxFile> {
      assertOpen();
      const full = resolveFilePath(path, false);
      const maxBytes = readOptions?.maxBytes ?? DEFAULT_READ_BYTES;
      const info = statSync(full);
      const toRead = Math.min(info.size, maxBytes);
      const buffer = Buffer.alloc(toRead);
      const fd = openSync(full, "r");
      try {
        let offset = 0;
        while (offset < toRead) {
          const n = readSync(fd, buffer, offset, toRead - offset, offset);
          if (n === 0) break;
          offset += n;
        }
      } finally {
        closeSync(fd);
      }
      return { bytes: buffer, size: info.size, truncated: info.size > maxBytes };
    },

    async writeFile(path: string, content: string | Uint8Array): Promise<void> {
      assertOpen();
      const full = resolveFilePath(path, true);
      mkdirSync(dirname(full), { recursive: true });
      const temp = `${full}.ta-tmp-${randomBytes(6).toString("hex")}`;
      writeFileSync(temp, content);
      renameSync(temp, full);
    },

    async forward(port: number): Promise<Duplex> {
      assertOpen();
      return new Promise<Duplex>((resolveSocket, rejectSocket) => {
        const socket = net.connect({ host: "127.0.0.1", port }, () => resolveSocket(socket));
        socket.once("error", rejectSocket);
      });
    },

    close() {
      if (closed) return;
      closed = true;
      rmSync(scratchDir, { recursive: true, force: true });
    },
  };
}
