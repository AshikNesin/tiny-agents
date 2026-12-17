import { spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  createSandbox,
  sandbox,
  SandboxError,
  type Sandbox,
} from "../../../../packages/sandbox-sdk/src/index";
import { SandboxTimeoutError } from "../../../../packages/sandbox-sdk/src/ssh/connection";
import { sshMachine } from "../../../../packages/sandbox-sdk/src/ssh/machine";
import { pollUntil, singleFlight } from "../../../../packages/sandbox-sdk/src/ready";
import type {
  SandboxConnection,
  SandboxExecResult,
} from "../../../../packages/sandbox-sdk/src/ssh/sandbox-connection";
import { startFakeSandboxServer } from "../../../../packages/sandbox/src/testing-ssh-server";
import { has } from "../../../capabilities";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function tempHome(): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "ta-sdk-home-")));
  cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

interface LocalShell extends SandboxConnection {
  closed: boolean;
}

function localShell(home: string): LocalShell {
  const at = (path: string) => (isAbsolute(path) ? path : join(home, path));
  const connection: LocalShell = {
    host: "local-bash",
    closed: false,
    exec(command, options = {}) {
      return new Promise<SandboxExecResult>((resolve, reject) => {
        const child = spawn("bash", ["-c", command], {
          cwd: home,
          env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, LC_ALL: "C" },
        });
        const out: Buffer[] = [];
        let err = "";
        let settled = false;
        const stop = (error: Error) => {
          if (settled) return;
          settled = true;
          child.kill("SIGKILL");
          reject(error);
        };
        const timeoutMs = options.timeoutMs ?? 120_000;
        const timer = setTimeout(() => stop(new SandboxTimeoutError(timeoutMs)), timeoutMs);
        options.signal?.addEventListener(
          "abort",
          () => stop(new Error("Stopped before the command finished.")),
          { once: true },
        );
        child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
        child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString("utf8")));
        child.on("close", (code) => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          resolve({
            stdout: Buffer.concat(out),
            stderr: err,
            exitCode: code ?? 255,
            truncated: false,
          });
        });
        if (options.stdin !== undefined) child.stdin.end(options.stdin);
        else child.stdin.end();
      });
    },
    pty: () => Promise.reject(new Error("no pty here")),
    async readFile(path, options) {
      const bytes = await readFile(at(path));
      const max = options?.maxBytes ?? 200_000;
      return { bytes: bytes.subarray(0, max), size: bytes.length, truncated: bytes.length > max };
    },
    async writeFile(path, content) {
      await writeFile(at(path), content);
    },
    forward: () => Promise.reject(new Error("no forwarding here")),
    close() {
      connection.closed = true;
    },
  };
  return connection;
}

function localBox(workdir?: string): { home: string; box: Sandbox; connection: LocalShell } {
  const home = tempHome();
  const connection = localShell(home);
  const box = sandbox(
    connection,
    workdir === undefined ? {} : { workdir: workdir.replace("$HOME", home) },
  );
  return { home, box, connection };
}

async function rejection(promise: Promise<unknown>): Promise<SandboxError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof SandboxError) return error;
    throw error;
  }
  throw new Error("expected a SandboxError, but the call resolved");
}

describe("run", () => {
  it("returns a failed command as a result, with its output, instead of throwing", async () => {
    const { box } = localBox();
    const result = await box.run("echo built; echo 'no tests found' >&2; exit 3");
    expect(result).toMatchObject({
      ok: false,
      exitCode: 3,
      stdout: "built\n",
      stderr: "no tests found\n",
      output: "built\nno tests found\n",
      timedOut: false,
      aborted: false,
      truncated: false,
      command: "echo built; echo 'no tests found' >&2; exit 3",
    });
  });

  it("runs in cwd with env values exported as given", async () => {
    const { home, box } = localBox();
    mkdirSync(join(home, "app"));
    const result = await box.run('pwd; printf "%s\\n" "$GREETING"', {
      cwd: "app",
      env: { GREETING: "it's $HOME `here`" },
    });
    expect(result.ok).toBe(true);
    expect(result.stdout).toBe(`${home}/app\nit's $HOME \`here\`\n`);
  });

  it("feeds stdin to the command", async () => {
    const { box } = localBox();
    expect((await box.run("tr a-z A-Z", { stdin: "quiet" })).stdout).toBe("QUIET");
  });

  it("returns a timed-out command as a result with no exit code", async () => {
    const { box } = localBox();
    const result = await box.run("sleep 5", { timeoutMs: 100 });
    expect(result).toMatchObject({ ok: false, exitCode: null, timedOut: true, aborted: false });
  });

  it("returns an aborted command as a result", async () => {
    const { box } = localBox();
    const stop = new AbortController();
    const running = box.run("sleep 5", { signal: stop.signal });
    setTimeout(() => stop.abort(), 50);
    expect(await running).toMatchObject({
      ok: false,
      exitCode: null,
      aborted: true,
      timedOut: false,
    });
  });

  it("refuses an env name the shell cannot export", async () => {
    const { box } = localBox();
    const error = await rejection(box.run("true", { env: { "BAD-NAME": "x" } }));
    expect(error.code).toBe("invalid_argument");
    expect(error.message).toBe("Not a valid environment variable name: BAD-NAME");
  });
});

describe("$", () => {
  it("quotes every value, lists included", async () => {
    const { home, box } = localBox();
    const name = "it's a $file; rm -rf x.txt";
    const result = await box.$`touch ${name} ${["one two", 3]} && ls -1`;
    expect(result.ok).toBe(true);
    expect(result.stdout).toBe(["3", "it's a $file; rm -rf x.txt", "one two", ""].join("\n"));
    expect(statSync(join(home, name)).isFile()).toBe(true);
  });

  it("takes run options first", async () => {
    const { home, box } = localBox();
    mkdirSync(join(home, "app"));
    expect((await box.$({ cwd: "app" })`pwd`).stdout).toBe(`${home}/app\n`);
  });
});

describe("files", () => {
  it("writes into folders that do not exist yet, and reads text and bytes back", async () => {
    const { home, box } = localBox();
    await box.files.write("app/config/.env", "PORT=3000\n");
    await box.files.write("app/logo.bin", new Uint8Array([0, 255, 7]));
    expect(readFileSync(join(home, "app/config/.env"), "utf8")).toBe("PORT=3000\n");
    expect(await box.files.read("app/config/.env")).toBe("PORT=3000\n");
    expect(Array.from(await box.files.read("app/logo.bin", { as: "bytes" }))).toEqual([0, 255, 7]);
  });

  it.skipIf(!has("gnu-chmod"))("sets the mode it is given", async () => {
    const { home, box } = localBox();
    await box.files.write("run.sh", "#!/bin/sh\n", { mode: 0o750 });
    expect(statSync(join(home, "run.sh")).mode & 0o777).toBe(0o750);
  });

  it("says which file is missing, which path is a folder, and which file is too large", async () => {
    const { home, box } = localBox();
    mkdirSync(join(home, "src"));
    writeFileSync(join(home, "big.txt"), "0123456789");
    const missing = await rejection(box.files.read("nope.txt"));
    expect([missing.code, missing.message]).toEqual(["file_not_found", "No such file: nope.txt"]);
    const folder = await rejection(box.files.read("src"));
    expect([folder.code, folder.message]).toEqual(["invalid_argument", "src is not a file."]);
    const big = await rejection(box.files.read("big.txt", { maxBytes: 4 }));
    expect(big.code).toBe("file_too_large");
  });

  it("edits text that is there exactly once, and refuses otherwise", async () => {
    const { home, box } = localBox();
    writeFileSync(join(home, "server.ts"), "listen(3000); // was 3000\nstart();\n");
    await box.files.edit("server.ts", { find: "start();", replace: "start($&);" });
    expect(readFileSync(join(home, "server.ts"), "utf8")).toBe(
      "listen(3000); // was 3000\nstart($&);\n",
    );
    expect(
      (await rejection(box.files.edit("server.ts", { find: "4000", replace: "x" }))).code,
    ).toBe("edit_not_found");
    expect(
      (await rejection(box.files.edit("server.ts", { find: "3000", replace: "x" }))).code,
    ).toBe("edit_not_unique");
  });

  it.skipIf(!has("gnu-find"))(
    "lists a folder, or all of it, with each entry's type and size",
    async () => {
      const { home, box } = localBox();
      mkdirSync(join(home, "app/src"), { recursive: true });
      writeFileSync(join(home, "app/package.json"), "{}");
      writeFileSync(join(home, "app/src/index.ts"), "export {};\n");
      const top = await box.files.list("app");
      expect(
        top.map(({ path, type, size }) => ({ path, type, ...(type === "file" ? { size } : {}) })),
      ).toEqual([
        { path: "app/package.json", type: "file", size: 2 },
        { path: "app/src", type: "directory" },
      ]);
      const stamp = new Date("2026-01-02T03:04:05.678Z");
      utimesSync(join(home, "app/package.json"), stamp, stamp);
      expect((await box.files.stat("app/package.json")).modifiedAt).toBe(1767323045678);
      const all = await box.files.list("app", { recursive: true });
      expect(all.map((entry) => entry.path)).toEqual([
        "app/package.json",
        "app/src",
        "app/src/index.ts",
      ]);
      expect((await rejection(box.files.list("missing"))).code).toBe("file_not_found");
      expect((await rejection(box.files.list("app/package.json"))).code).toBe("invalid_argument");
    },
  );

  it.skipIf(!has("gnu-find"))("stats, checks, makes and removes paths", async () => {
    const { home, box } = localBox();
    await box.files.mkdir("-odd/deep");
    expect(statSync(join(home, "-odd/deep")).isDirectory()).toBe(true);
    expect(await box.files.stat("-odd")).toMatchObject({ path: "-odd", type: "directory" });
    expect(await box.files.exists("-odd/deep")).toBe(true);
    expect(await box.files.exists("-odd/none")).toBe(false);
    const folder = await rejection(box.files.remove("-odd"));
    expect([folder.code, folder.message]).toEqual([
      "invalid_argument",
      "-odd is a folder; pass { recursive: true } to remove it.",
    ]);
    await box.files.remove("-odd", { recursive: true });
    await box.files.remove("never-there.txt");
    expect(await box.files.exists("-odd")).toBe(false);
    expect((await rejection(box.files.stat("-odd"))).code).toBe("file_not_found");
  });
});

describe("workdir", () => {
  it.skipIf(!has("gnu-find"))(
    "starts relative paths and commands in the workdir, and leaves absolute paths alone",
    async () => {
      const { home, box } = localBox("$HOME/workspace");
      mkdirSync(join(home, "workspace"));
      expect(box.workdir).toBe(`${home}/workspace`);
      expect((await box.run("pwd")).stdout).toBe(`${home}/workspace\n`);
      await box.files.write("notes.md", "hi");
      expect(readFileSync(join(home, "workspace/notes.md"), "utf8")).toBe("hi");
      await box.files.write(`${home}/top.md`, "top");
      expect(readFileSync(join(home, "top.md"), "utf8")).toBe("top");
      expect((await box.files.list(".")).map((entry) => entry.path)).toEqual([
        `${home}/workspace/notes.md`,
      ]);
    },
  );

  it("must be an absolute path", () => {
    expect(() => sandbox(localShell(tempHome()), { workdir: "workspace" })).toThrow(
      "workdir must be an absolute path, such as /workspace; got workspace",
    );
  });
});

describe("close", () => {
  it("refuses work after close, and leaves a connection it does not own open", async () => {
    const { box, connection } = localBox();
    box.close();
    expect(connection.closed).toBe(false);
    expect((await rejection(box.run("true"))).code).toBe("closed");
    expect((await rejection(box.files.read("x"))).code).toBe("closed");
    expect((await rejection(box.forward(3000))).code).toBe("closed");
  });
});

describe("createSandbox over SSH", () => {
  it("runs commands and moves files on a machine, then closes its own connection", async () => {
    const server = await startFakeSandboxServer((command) =>
      command === "uname -n"
        ? { stdout: "box-1\n" }
        : { stderr: `unknown: ${command}`, exitCode: 127 },
    );
    cleanups.push(() => server.close());
    const box = createSandbox(sshMachine({ host: "127.0.0.1", port: server.port }));
    cleanups.push(() => box.close());

    expect(await box.run("uname -n")).toMatchObject({ ok: true, exitCode: 0, stdout: "box-1\n" });
    await box.files.write("hello.txt", "from the sdk");
    expect(readFileSync(join(server.root, "hello.txt"), "utf8")).toBe("from the sdk");
    expect(await box.files.read("hello.txt")).toBe("from the sdk");

    expect(server.open).toBeGreaterThan(0);
    box.close();
    await until(() => server.open === 0);
    expect((await rejection(box.run("uname -n"))).code).toBe("closed");
  });

  it("reports a machine it cannot reach as a retryable error", async () => {
    const port = await closedPort();
    const box = createSandbox(sshMachine({ host: "127.0.0.1", port }));
    cleanups.push(() => box.close());
    const error = await rejection(box.run("true"));
    expect(error.code).toBe("unreachable");
    expect(error.retryable).toBe(true);
    expect(error.message).toContain(`ECONNREFUSED 127.0.0.1:${port}`);
  });
});

async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function until(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100 && !check(); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(check()).toBe(true);
}

describe("machine readiness", () => {
  it("shares one preparation between callers, and prepares again once it settles", async () => {
    let runs = 0;
    let finish = () => {};
    const ready = singleFlight(
      () =>
        new Promise<number>((resolve) => {
          runs += 1;
          finish = () => resolve(runs);
        }),
    );
    const first = ready();
    const second = ready();
    finish();
    expect(await Promise.all([first, second])).toEqual([1, 1]);
    const third = ready();
    finish();
    expect(await third).toBe(2);
  });

  it("polls until done, and throws the timeout once past its deadline", async () => {
    let clock = 0;
    const naps: number[] = [];
    const poll = (states: string[]) =>
      pollUntil({
        first: states.shift()!,
        next: async () => states.shift()!,
        done: (state) => state === "running",
        timedOut: (state) => new Error(`still ${state} after 3s`),
        timeoutMs: 3_000,
        pollMs: 1_000,
        now: () => clock,
        sleep: async (ms) => {
          naps.push(ms);
          clock += ms;
        },
      });
    expect(await poll(["starting", "starting", "running"])).toBe("running");
    expect(naps).toEqual([1_000, 1_000]);
    await expect(
      poll(["starting", "starting", "starting", "starting", "starting"]),
    ).rejects.toThrow("still starting after 3s");
  });
});
