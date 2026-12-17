import { randomBytes } from "node:crypto";
import { shQuote, type SandboxConnection } from "@tiny-agents/sandbox";
import { middleOutTruncate, OUTPUT_CHARS } from "./sandbox-io";

export interface TrackedProcess {
  taskId: string;
  pid: number;
  logPath: string;
  exitPath: string;
  command: string;
  startedAt: number;
  status: "running" | "exited";
  exitCode?: number;
}

export interface ProcessReadResult {
  taskId: string;
  status: "running" | "exited";
  exitCode?: number;
  logPath: string;
  offset: number;
  nextOffset: number;
  output: string;
}

export function sessionSnapshotCommand(sessionId: string, command: string, cwd?: string): string {
  const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "default";
  const snap = `/tmp/ta-sess-${safeId}.env`;
  const lines = [
    `TA_SNAP=${shQuote(snap)}`,
    `[ -f "$TA_SNAP" ] && . "$TA_SNAP" 2>/dev/null || true`,
    ...(cwd ? [`cd -- ${shQuote(cwd)} || exit 1`] : []),
    command,
    "TA_RC=$?",
    `TA_TMP="$(mktemp "${snap}.XXXXXX")"`,
    `printf 'cd -- %q\\n' "$PWD" > "$TA_TMP"`,
    `export -p | grep -v -E '^declare -x (PWD|OLDPWD|SHLVL|_|TA_SNAP|TA_TMP|TA_RC)=' >> "$TA_TMP" 2>/dev/null || true`,
    `mv -f "$TA_TMP" "$TA_SNAP"`,
    `exit "$TA_RC"`,
  ];
  return lines.join("\n");
}

export class SandboxProcessRegistry {
  readonly #tasks = new Map<string, TrackedProcess>();

  get(taskId: string): TrackedProcess | undefined {
    return this.#tasks.get(taskId);
  }

  list(): TrackedProcess[] {
    return [...this.#tasks.values()];
  }

  async spawn(
    connection: SandboxConnection,
    command: string,
    options: { cwd?: string } = {},
  ): Promise<TrackedProcess> {
    const taskId = `task_${randomBytes(4).toString("hex")}`;
    const logPath = `/tmp/ta-${taskId}.log`;
    const exitPath = `/tmp/ta-${taskId}.exit`;
    const inner = [
      ...(options.cwd ? [`cd -- ${shQuote(options.cwd)} || exit 1`] : []),
      command,
    ].join("\n");
    const runner = `${inner}\nprintf '%s' "$?" > ${shQuote(exitPath)}`;
    const detached = `nohup bash -c ${shQuote(runner)} > ${shQuote(logPath)} 2>&1 < /dev/null &`;
    const launch = `if command -v setsid >/dev/null 2>&1; then setsid ${detached} else set -m; ${detached} fi; printf '%s' "$!"`;
    const res = await connection.exec(launch, { timeoutMs: 15_000, maxBytes: 4096 });
    const pid = Number(res.stdout.toString("utf8").trim());
    const entry: TrackedProcess = {
      taskId,
      pid: Number.isFinite(pid) ? pid : 0,
      logPath,
      exitPath,
      command,
      startedAt: Date.now(),
      status: "running",
    };
    this.#tasks.set(taskId, entry);
    return entry;
  }

  async probe(connection: SandboxConnection, taskId: string): Promise<TrackedProcess> {
    const task = this.#tasks.get(taskId);
    if (!task) throw new Error(`Unknown task_id: ${taskId}`);
    if (task.status === "exited") return task;
    const check = [
      `if [ -f ${shQuote(task.exitPath)} ]; then printf 'EXIT:%s' "$(cat ${shQuote(task.exitPath)})";`,
      `elif [ ${task.pid} -gt 0 ] && kill -0 ${task.pid} 2>/dev/null; then printf 'RUNNING';`,
      `else printf 'EXIT:1'; fi`,
    ].join(" ");
    const res = await connection.exec(check, { timeoutMs: 10_000, maxBytes: 256 });
    const marker = res.stdout.toString("utf8").trim();
    if (marker.startsWith("EXIT:")) {
      task.status = "exited";
      const parsed = Number(marker.slice(5));
      task.exitCode = Number.isFinite(parsed) ? parsed : 1;
    }
    return task;
  }

  async readFromOffset(
    connection: SandboxConnection,
    taskId: string,
    fromOffset = 0,
    maxChars = OUTPUT_CHARS,
  ): Promise<ProcessReadResult> {
    const task = await this.probe(connection, taskId);
    const safeOffset = Math.max(0, Math.floor(fromOffset));
    const readCmd = [
      `if [ -f ${shQuote(task.logPath)} ]; then`,
      `  SZ=$(wc -c < ${shQuote(task.logPath)} | tr -d ' ')`,
      `  printf '%s\\n' "$SZ"`,
      `  if [ "$SZ" -gt ${safeOffset} ]; then tail -c +${safeOffset + 1} ${shQuote(task.logPath)} | head -c 60000; fi`,
      `else printf '0\\n'; fi`,
    ].join("\n");
    const res = await connection.exec(readCmd, { timeoutMs: 15_000, maxBytes: 65_536 });
    const raw = res.stdout.toString("utf8");
    const nl = raw.indexOf("\n");
    const size = nl === -1 ? safeOffset : Number(raw.slice(0, nl).trim());
    const body = nl === -1 ? "" : raw.slice(nl + 1);
    const totalBytes = Number.isFinite(size) ? size : safeOffset + Buffer.byteLength(body);
    const nextOffset = Math.min(totalBytes, safeOffset + Buffer.byteLength(body));
    return {
      taskId,
      status: task.status,
      ...(task.exitCode !== undefined ? { exitCode: task.exitCode } : {}),
      logPath: task.logPath,
      offset: safeOffset,
      nextOffset,
      output: middleOutTruncate(body, maxChars, task.logPath),
    };
  }

  async wait(
    connection: SandboxConnection,
    taskId: string,
    options: {
      waitFor: "now" | "next_write" | "exit";
      fromOffset?: number;
      timeoutMs?: number;
      pollMs?: number;
    },
  ): Promise<ProcessReadResult> {
    const fromOffset = Math.max(0, Math.floor(options.fromOffset ?? 0));
    if (options.waitFor === "now") {
      return this.readFromOffset(connection, taskId, fromOffset);
    }
    const budgetMs = Math.min(options.timeoutMs ?? 30_000, 300_000);
    const startedAt = Date.now();
    const pollMs = options.pollMs ?? Math.min(250, Math.max(25, Math.floor(budgetMs / 4)));
    let sleptMs = 0;
    while (true) {
      const snap = await this.readFromOffset(connection, taskId, fromOffset);
      if (snap.status === "exited") return snap;
      if (options.waitFor === "next_write" && snap.nextOffset > fromOffset) return snap;
      const elapsed = Math.max(Date.now() - startedAt, sleptMs);
      if (elapsed >= budgetMs) return snap;
      const step = Math.min(pollMs, Math.max(10, budgetMs - elapsed));
      await new Promise((r) => setTimeout(r, step));
      sleptMs += step;
    }
  }

  async kill(
    connection: SandboxConnection,
    target: { taskId?: string; port?: number },
  ): Promise<string> {
    if (target.port !== undefined) {
      const cmd = `fuser -k -TERM ${target.port}/tcp 2>/dev/null || lsof -ti tcp:${target.port} | xargs -r kill -TERM 2>/dev/null || true`;
      await connection.exec(cmd, { timeoutMs: 10_000, maxBytes: 1024 });
      return `Sent SIGTERM to listener on port ${target.port}.`;
    }
    if (!target.taskId) throw new Error("Provide task_id or port to kill.");
    const task = this.#tasks.get(target.taskId);
    if (!task) throw new Error(`Unknown task_id: ${target.taskId}`);
    if (task.pid > 0) {
      const cmd = `kill -TERM -- -${task.pid} 2>/dev/null || kill -TERM ${task.pid} 2>/dev/null || true; sleep 0.2; kill -0 ${task.pid} 2>/dev/null && (kill -KILL -- -${task.pid} 2>/dev/null || kill -KILL ${task.pid} 2>/dev/null || true) || true`;
      await connection.exec(cmd, { timeoutMs: 10_000, maxBytes: 1024 });
    }
    task.status = "exited";
    task.exitCode = task.exitCode ?? 143;
    return `Stopped ${task.taskId} (pid ${task.pid}).`;
  }
}
