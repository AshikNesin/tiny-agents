import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { createSandboxToolkit } from "../../../../packages/agent/src/toolkits/sandbox";
import { SandboxTimeoutError } from "../../../../packages/sandbox-sdk/src/ssh/connection";
import {
  createSandboxConnection,
  type SandboxConnection,
} from "../../../../packages/sandbox-sdk/src/ssh/sandbox-connection";
import { sshMachine } from "../../../../packages/sandbox-sdk/src/ssh/machine";
import { startFakeSandboxServer } from "../../../../packages/sandbox/src/testing-ssh-server";
import type { Capability } from "../../../../packages/agent/src/capabilities";
import { fakeSandboxConnection } from "./sandbox-connection-fake";

async function run(capability: Capability, name: string, args: Record<string, unknown>) {
  const tool = capability.extension.tools!.find((t) => t.name === name)!;
  const result = (await tool.execute(
    args as never,
    {} as ToolExecutionApi,
    BACKGROUND_CONTEXT,
  )) as ToolExecutionResult;
  const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
  return { ...result, text };
}

describe("sandbox toolkit (unit, in-memory connection)", () => {
  it("shows a setup hint without a sandbox connection", () => {
    const sandbox = createSandboxToolkit({});
    expect(sandbox.setupHint).toContain("Settings → Features");
    expect(sandbox.id).toBe("sandbox");
  });

  it("declares tool metadata: read_file read-only, side-effecting tools not", () => {
    const sandbox = createSandboxToolkit({ connection: fakeSandboxConnection() });
    const byName = Object.fromEntries(sandbox.tools.map((t) => [t.name, t]));
    expect(byName.read_file.readOnly).toBe(true);
    expect(byName.exec.readOnly).toBeUndefined();
    expect(byName.process.readOnly).toBeUndefined();
    expect(byName.edit_file.readOnly).toBeUndefined();
    expect(byName.write_file.readOnly).toBeUndefined();
    expect(byName.codemode.readOnly).toBeUndefined();
  });

  it("returns output and exit code for a successful command", async () => {
    const connection = fakeSandboxConnection({ exec: (c) => ({ stdout: `ran: ${c}` }) });
    const sandbox = createSandboxToolkit({ connection });
    const result = await run(sandbox, "exec", { command: "ls" });
    expect(result.text).toBe("<sandbox_output>\nran: ls\n</sandbox_output>");
    expect(result.isError).toBeUndefined();
    expect(result.details).toEqual({ exitCode: 0 });
    expect(connection.execs[0]!.options).toEqual({ timeoutMs: 120_000, maxBytes: 60_000 });
  });

  it("puts stderr after stdout and caps what reaches the model", async () => {
    const connection = fakeSandboxConnection({
      exec: (c) =>
        c === "noisy" ? { stdout: "out\n", stderr: "warn\n" } : { stdout: "y".repeat(40_000) },
    });
    const sandbox = createSandboxToolkit({ connection });
    expect((await run(sandbox, "exec", { command: "noisy" })).text).toBe(
      "<sandbox_output>\nout\n\nwarn\n</sandbox_output>",
    );
    const big = await run(sandbox, "exec", { command: "big" });
    expect(big.text).toContain("10000 chars");
    expect(big.text).toContain("omitted");
  });

  it("wraps nonzero exit codes as tool errors with the code and output", async () => {
    const connection = fakeSandboxConnection({ exec: () => ({ stdout: "boom", exitCode: 127 }) });
    const sandbox = createSandboxToolkit({ connection });
    const result = await run(sandbox, "exec", { command: "nope" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("exit 127");
    expect(result.text).toContain("boom");
  });

  it("annotates benign exits (grep exit 1) and signal exits (137 SIGKILL)", async () => {
    const connection = fakeSandboxConnection({
      exec: (c) =>
        c.startsWith("grep") ? { stdout: "", exitCode: 1 } : { stdout: "", exitCode: 137 },
    });
    const sandbox = createSandboxToolkit({ connection });
    const grep = await run(sandbox, "exec", { command: "grep needle /tmp/f" });
    expect(grep.isError).toBeUndefined();
    expect(grep.text).toContain("no matches");
    const killed = await run(sandbox, "exec", { command: "oom" });
    expect(killed.isError).toBe(true);
    expect(killed.text).toContain("SIGKILL");
  });

  it("reports a connection failure as the connection words it", async () => {
    const connection = fakeSandboxConnection({
      exec: () => {
        throw new Error(
          "Cannot reach the sandbox (connect ECONNREFUSED 100.77.69.117:22). Is it online and on the tailnet?",
        );
      },
    });
    const result = await run(createSandboxToolkit({ connection }), "exec", {
      command: "ls",
    });
    expect(result).toMatchObject({
      isError: true,
      text: "Cannot reach the sandbox (connect ECONNREFUSED 100.77.69.117:22). Is it online and on the tailnet?",
    });
  });

  it("explains a timeout with the way out", async () => {
    const connection = fakeSandboxConnection({
      exec: (_c, options) => {
        throw new SandboxTimeoutError(options.timeoutMs!);
      },
    });
    const sandbox = createSandboxToolkit({ connection });
    const result = await run(sandbox, "exec", { command: "cargo build", timeout_secs: 5 });
    expect(result.isError).toBe(true);
    expect(result.text).toBe(
      "Command timed out after 5s. Rerun with background:true or use process to monitor long commands.",
    );
    expect(connection.execs).toHaveLength(1);
  });

  it("marks replay policy: read_file safe, side effects unsafe", () => {
    const sandbox = createSandboxToolkit({});
    const policy = Object.fromEntries(sandbox.extension.tools!.map((t) => [t.name, t.replay]));
    expect(policy).toEqual({
      exec: "unsafe",
      process: "unsafe",
      read_file: "safe",
      edit_file: "unsafe",
      write_file: "unsafe",
      codemode: "unsafe",
    });
  });

  it("refuses to run without a connection, even if the capability is enabled", async () => {
    const sandbox = createSandboxToolkit({});
    const result = await run(sandbox, "exec", { command: "ls" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("Settings → Features");
  });

  it("wraps background commands in setsid/nohup and returns a tracked task id and log path", async () => {
    const connection = fakeSandboxConnection({
      exec: (c) => ({ stdout: c.includes("setsid") ? "4242" : "no" }),
    });
    const sandbox = createSandboxToolkit({ connection });
    const result = await run(sandbox, "exec", { command: "npm run build", background: true });
    expect(result.isError).toBeUndefined();
    expect(connection.execs[0]!.command).toMatch(/^setsid nohup bash -c /);
    expect(result.text).toContain("4242");
    expect(result.text).toContain("task_");
    expect(result.text).toContain("/tmp/ta-task_");
  });

  it("keeps a confined background command running as its own unit past the call", async () => {
    const connection = fakeSandboxConnection({
      exec: (c) => ({
        stdout: c.includes("ta-detach-")
          ? "Running as unit: ta-detach-4242.service"
          : `ran: ${c.slice(0, 20)}`,
      }),
    });
    const sandbox = createSandboxToolkit({ connection, egressAllowlist: "registry.npmjs.org" });
    const result = await run(sandbox, "exec", { command: "npm run build", background: true });
    expect(result.isError).toBeUndefined();
    const sent = connection.execs[0]!.command;
    expect(sent).toContain("--unit=ta-detach-");
    expect(sent).not.toContain("--wait");
    expect(sent).not.toContain("--pipe");
    expect(sent).not.toContain("RuntimeMaxSec");
    expect(sent).not.toContain("setsid nohup");
    expect(sent).toContain("npm run build");
    expect(result.text).toContain("ta-detach-");
  });

  it("describes a binary file instead of corrupting it", async () => {
    const files = new Map([
      ["/blob.bin", Buffer.from([0xff, 0xfe, 0x00, 0x81])],
      ["/cut.txt", Buffer.from("añb")],
    ]);
    const sandbox = createSandboxToolkit({ connection: fakeSandboxConnection({ files }) });
    const binary = await run(sandbox, "read_file", { path: "/blob.bin" });
    expect(binary.text).toMatch(/^\[binary file, 4 bytes\]/);
    const cut = await run(sandbox, "read_file", { path: "/cut.txt", max_bytes: 2 });
    expect(cut.text).toBe("a�");
    expect(cut.details).toEqual({ truncated: true });
  });

  it("supports line-ranged read_file and surgical edit_file with unified diff", async () => {
    const files = new Map([["/app.txt", Buffer.from("one\ntwo\nthree\nfour\n")]]);
    const sandbox = createSandboxToolkit({ connection: fakeSandboxConnection({ files }) });
    const slice = await run(sandbox, "read_file", { path: "/app.txt", offset: 2, limit: 2 });
    expect(slice.text).toContain("two\nthree");
    expect(slice.text).toContain("Lines 2-3 of 4");

    const edited = await run(sandbox, "edit_file", {
      path: "/app.txt",
      old_text: "two",
      new_text: "TWO",
    });
    expect(edited.isError).toBeUndefined();
    expect(edited.text).toContain("-two");
    expect(edited.text).toContain("+TWO");
    expect(files.get("/app.txt")?.toString("utf8")).toBe("one\nTWO\nthree\nfour\n");
  });

  it("runs multi-step scripts in QuickJS codemode and returns only the distilled result", async () => {
    const files = new Map([["/nums.json", Buffer.from("[1,2,3,4]")]]);
    const sandbox = createSandboxToolkit({ connection: fakeSandboxConnection({ files }) });
    const res = await run(sandbox, "codemode", {
      code: `
        const raw = await sandbox.read("/nums.json");
        const sum = JSON.parse(raw).reduce((a, b) => a + b, 0);
        await sandbox.write("/sum.txt", String(sum));
        return { sum };
      `,
    });
    expect(res.isError).toBeUndefined();
    expect(res.text).toBe('{"sum":10}');
    expect(files.get("/sum.txt")?.toString("utf8")).toBe("10");
  });
});

describe("sandbox toolkit (integration, in-process SSH server)", () => {
  let server: Awaited<ReturnType<typeof startFakeSandboxServer>>;
  let connection: SandboxConnection;

  beforeAll(async () => {
    server = await startFakeSandboxServer((command) => {
      if (command.startsWith("echo ")) return { stdout: command.slice(5) };
      if (command === "false") return { stdout: "", exitCode: 1 };
      return { stdout: "" };
    });
    connection = createSandboxConnection(sshMachine({ host: "127.0.0.1", port: server.port }));
  });

  afterAll(() => {
    connection?.close();
    server?.close();
  });

  const toolkit = () => createSandboxToolkit({ connection });

  it("runs commands over the real ssh2 client with none-auth", async () => {
    const result = await run(toolkit(), "exec", { command: "echo hello from the wire" });
    expect(result.text).toContain("hello from the wire");
    expect(server.execCalls).toContain("echo hello from the wire");
  });

  it("writes then reads a file through real SFTP, round-trip intact", async () => {
    const sandbox = toolkit();
    const payload = "line one\nline two — ünïcödé ✓\n";
    const wrote = await run(sandbox, "write_file", { path: "/notes.txt", content: payload });
    expect(wrote.isError).toBeUndefined();
    const read = await run(sandbox, "read_file", { path: "/notes.txt" });
    expect(read.text).toBe(payload);
  });

  it("overwrites an existing file atomically (temp name then rename)", async () => {
    const sandbox = toolkit();
    await run(sandbox, "write_file", { path: "/over.txt", content: "first" });
    await run(sandbox, "write_file", { path: "/over.txt", content: "second, longer" });
    const read = await run(sandbox, "read_file", { path: "/over.txt" });
    expect(read.text).toBe("second, longer");
  });

  it("reads a missing file as a readable error", async () => {
    const result = await run(toolkit(), "read_file", { path: "/nope.txt" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/no such file/i);
  });

  it("reports nonzero exits from the real server", async () => {
    const result = await run(toolkit(), "exec", { command: "false" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("exit 1");
  });
});
