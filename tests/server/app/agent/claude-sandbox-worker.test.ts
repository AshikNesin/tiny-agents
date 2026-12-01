import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  CLAUDE_WORKER_PACKAGES,
  CLAUDE_WORKER_STACK_VERSION,
  claudeLoginShellLine,
  ensureWorkerCommand,
  installWorkerCommand,
  parseEnsureOutput,
  stopWorkerCommand,
  uploadWorkerCommand,
  workerPackageJson,
} from "../../../../packages/agent/src/engines/claude-code/sandbox-setup";
import { createSandboxClaudeWorker } from "../../../../packages/agent/src/engines/claude-code/sandbox-worker";
import { ClaudePlan } from "../../../../packages/agent/src/engines/claude-code/plan";
import {
  FORBIDDEN_BACKEND_FLAGS,
  FORBIDDEN_OVERRIDE_KEYS,
} from "../../../../packages/claude-worker/src/index";
import { fakeSandboxConnection } from "./sandbox-connection-fake";
import { until } from "../../fixtures/until";

const FAKE_WORKER = `
import { createServer } from "node:net";
import { writeFileSync } from "node:fs";
const token = await new Promise((resolve) => {
  let text = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => (text += chunk));
  process.stdin.on("end", () => resolve(text.trim()));
});
writeFileSync(new URL("./token.txt", import.meta.url), token);
writeFileSync(new URL("./env.json", import.meta.url), JSON.stringify(process.env));
createServer((s) => s.pipe(s)).listen(Number(process.env.CLAUDE_WORKER_PORT), "127.0.0.1");
`;

let home: string;
let dir: string;

function run(command: string, stdin?: string, env: Record<string, string> = {}) {
  return spawnSync("sh", ["-c", command], {
    input: stdin,
    encoding: "utf8",
    env: { ...process.env, HOME: home, ...env },
  });
}

function fakeInstall(
  authStatus = '{"loggedIn":true,"authMethod":"claude.ai","subscriptionType":"max"}',
) {
  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, `.stack-${CLAUDE_WORKER_STACK_VERSION}`), "");
  const cli = join(dir, "node_modules/.bin/claude");
  writeFileSync(cli, `#!/bin/sh\nprintf '%s\\n' '${authStatus}'\n`);
  chmodSync(cli, 0o755);
}

function fakeSandbox(env: Record<string, string> = {}) {
  return fakeSandboxConnection({
    exec: (command, options) =>
      new Promise((resolve) => {
        const child = spawn("sh", ["-c", command], { env: { ...process.env, HOME: home, ...env } });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
        child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
        child.on("exit", (code) =>
          setTimeout(() => resolve({ stdout, stderr, exitCode: code ?? 255 }), 50),
        );
        child.stdin.on("error", () => {});
        child.stdin.end(options.stdin);
      }),
    forward: (port) =>
      new Promise((resolve, reject) => {
        const socket = connect(port, "127.0.0.1");
        socket.once("connect", () => resolve(socket));
        socket.once("error", reject);
      }),
  });
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as { port: number };
      server.close(() => resolve(address.port));
    });
  });
}

function refuses(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(true));
  });
}

function echo(port: number, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => socket.write(text));
    socket.once("data", (d) => {
      socket.destroy();
      resolve(d.toString());
    });
    socket.once("error", reject);
  });
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "claude-sandbox-"));
  dir = join(home, ".tiny-agents/claude-worker");
});

afterEach(() => {
  run(stopWorkerCommand());
  rmSync(home, { recursive: true, force: true });
});

describe("the sandbox worker scripts", () => {
  it("pins the packages and strips every login override before starting", () => {
    const pkg = JSON.parse(workerPackageJson()) as { dependencies: Record<string, string> };
    expect(pkg.dependencies).toEqual(CLAUDE_WORKER_PACKAGES);
    const ensure = ensureWorkerCommand("abc", 8765);
    for (const key of [...FORBIDDEN_OVERRIDE_KEYS, ...FORBIDDEN_BACKEND_FLAGS]) {
      expect(ensure).toContain(`-u ${key}`);
    }
    expect(ensure).not.toContain("ANTHROPIC_BASE_URL=");
    expect(installWorkerCommand()).toContain("npm");
  });

  it("parses the ensure answers", () => {
    expect(parseEnsureOutput("missing\n")).toEqual({ state: "missing" });
    expect(parseEnsureOutput("upload")).toEqual({ state: "upload" });
    expect(parseEnsureOutput("noise\nok")).toEqual({ state: "ok" });
    expect(() => parseEnsureOutput("what")).toThrow(/unexpected/);
    expect(() => parseEnsureOutput("ok still-not-a-token")).toThrow(/unexpected/);
  });

  it("asks for the install, then the upload, then starts the worker once", async () => {
    const port = await freePort();
    const token = Buffer.alloc(32, 9).toString("base64");
    expect(run(ensureWorkerCommand("v1", port), token).stdout.trim()).toBe("missing");
    fakeInstall();
    expect(run(ensureWorkerCommand("v1", port), token).stdout.trim()).toBe("upload");

    const upload = run(uploadWorkerCommand("v1"), FAKE_WORKER);
    expect(upload.stdout.trim()).toBe("uploaded");

    const first = run(ensureWorkerCommand("v1", port), token, {
      ANTHROPIC_API_KEY: "sk-ant-api-should-not-pass",
      CLAUDE_CODE_USE_BEDROCK: "1",
    });
    expect(first.stderr).toBe("");
    expect(parseEnsureOutput(first.stdout)).toEqual({ state: "ok" });
    expect(await echo(port, "hi")).toBe("hi");

    expect(readFileSync(join(dir, "token.txt"), "utf8")).toBe(token);
    expect(existsSync(join(dir, "token"))).toBe(false);
    const env = JSON.parse(readFileSync(join(dir, "env.json"), "utf8")) as Record<string, string>;
    expect(env.CLAUDE_WORKER_TOKEN).toBeUndefined();
    expect("CLAUDE_WORKER_TOKEN" in env).toBe(false);
    expect(env.CLAUDE_CODE_COMMAND).toBe(join(dir, "node_modules/.bin/claude"));
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CODE_USE_BEDROCK).toBeUndefined();

    const pid = readFileSync(join(dir, "worker.pid"), "utf8");
    expect(parseEnsureOutput(run(ensureWorkerCommand("v1", port), token).stdout)).toEqual({
      state: "ok",
    });
    expect(readFileSync(join(dir, "worker.pid"), "utf8")).toBe(pid);

    const rotated = Buffer.alloc(32, 10).toString("base64");
    expect(run(ensureWorkerCommand("v1", port), rotated).stdout.trim()).toBe("ok");
    expect(readFileSync(join(dir, "worker.pid"), "utf8")).not.toBe(pid);
    expect(readFileSync(join(dir, "token.txt"), "utf8")).toBe(rotated);
    expect(run(ensureWorkerCommand("v2", port), token).stdout.trim()).toBe("upload");
  });

  it("types the sign-in into a shell, through Claude Code's own command", () => {
    expect(claudeLoginShellLine()).toMatch(/claude auth login$/);
  });
});

describe("the sandbox worker locator", () => {
  it("uploads the bundle, starts it, tunnels to it and restarts it when it dies", async () => {
    fakeInstall();
    const port = await freePort();
    const locator = createSandboxClaudeWorker({
      connection: fakeSandbox(),
      script: async () => FAKE_WORKER,
      port,
    });
    try {
      expect(locator.host).toBe("sandbox.test");
      const target = await locator.resolve();
      expect(target.url).toMatch(/^ws:\/\/127\.0\.0\.1:\d+$/);
      expect(Buffer.from(target.token, "base64")).toHaveLength(32);
      expect(readFileSync(join(dir, "token.txt"), "utf8")).toBe(target.token);
      expect(existsSync(join(dir, "token"))).toBe(false);
      const local = Number(new URL(target.url).port);
      expect(await echo(local, "through the tunnel")).toBe("through the tunnel");

      run(stopWorkerCommand());
      await until(() => refuses(port), "the stopped worker to free its port");
      expect(await echo(local, "again")).toBe("again");
      expect((await locator.resolve()).token).toBe(target.token);
      expect(readFileSync(join(dir, "token.txt"), "utf8")).toBe(target.token);
    } finally {
      locator.close();
    }
  });

  it("restarts the worker with a fresh token for a fresh app boot", async () => {
    fakeInstall();
    const port = await freePort();
    const first = createSandboxClaudeWorker({
      connection: fakeSandbox(),
      script: async () => FAKE_WORKER,
      port,
    });
    try {
      const boot = await first.resolve();
      const pid = readFileSync(join(dir, "worker.pid"), "utf8");
      const second = createSandboxClaudeWorker({
        connection: fakeSandbox(),
        script: async () => FAKE_WORKER,
        port,
      });
      const target = await second.resolve();
      expect(target.token).not.toBe(boot.token);
      expect(readFileSync(join(dir, "worker.pid"), "utf8")).not.toBe(pid);
      expect(readFileSync(join(dir, "token.txt"), "utf8")).toBe(target.token);
      const local = Number(new URL(target.url).port);
      expect(await echo(local, "fresh")).toBe("fresh");
      second.close();
    } finally {
      first.close();
    }
  });

  it("reports the Claude login the CLI prints, never more", async () => {
    fakeInstall('{"loggedIn":false}');
    const port = await freePort();
    const locator = createSandboxClaudeWorker({
      connection: fakeSandbox(),
      script: async () => FAKE_WORKER,
      port,
    });
    try {
      await locator.resolve();
      const account = await locator.account();
      expect(account).toMatchObject({ state: "ready", loggedIn: false, subscription: false });
      fakeInstall();
      expect(await locator.account()).toEqual({
        state: "ready",
        loggedIn: true,
        subscription: true,
        plan: "max",
      });
    } finally {
      locator.close();
    }
  });
});

describe("the engine's worker choice", () => {
  const sandbox = {
    mode: "sandbox" as const,
    host: "tiny-agents-vm",
    resolve: async () => ({ url: "ws://127.0.0.1:1", token: "t" }),
    prepare: () => {},
    account: async () => ({ state: "installing" as const }),
    invalidate: () => {},
    close: () => {},
  };

  it("uses the sandbox worker with nothing but the kill switch set", async () => {
    const engine = new ClaudePlan({
      state: () => ({ enabled: true, fallback: "pause" }),
      worker: sandbox,
    });
    expect(engine.status()).toEqual({
      enabled: true,
      fallback: "pause",
      configured: true,
      mode: "sandbox",
      workerHost: "tiny-agents-vm",
    });
    expect(await engine.account()).toEqual({ state: "installing" });
  });

  it("is unconfigured without a sandbox", () => {
    const engine = new ClaudePlan({});
    expect(engine.status()).toMatchObject({ configured: false, mode: "none" });
  });
});
