import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  InstaboxApiError,
  instaboxHostKeyHash,
  instaboxHttpApi,
  instaboxMachine,
  type InstaboxApi,
  type InstaboxMachineInfo,
  type InstaboxState,
} from "../../../../packages/sandbox-sdk/src/subpaths/instabox";
import { createMemoryHostKeyStore } from "../../../../packages/sandbox-sdk/src/ssh/connection";
import { sshMachine } from "../../../../packages/sandbox-sdk/src/ssh/machine";
import { createSandboxConnection } from "../../../../packages/sandbox-sdk/src/ssh/sandbox-connection";
import {
  startFakeSandboxServer,
  type ExecHandler,
} from "../../../../packages/sandbox/src/testing-ssh-server";
import {
  placeSettingViews,
  savePlaceSetting,
} from "../../../../apps/web/src/server/api/options/place-settings";
import { appEnv } from "../../../../apps/web/src/server/env";
import {
  sandboxConfigured,
  sandboxConnection,
  sandboxPublicKey,
} from "../../../../apps/web/src/server/api/sandbox/sandbox-host";
import { db, kv } from "../../../../apps/web/src/server/db";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

const echo: ExecHandler = (command) =>
  command.startsWith("echo ") ? { stdout: command.slice(5) } : { stdout: "" };

async function sshServer() {
  const server = await startFakeSandboxServer(echo, null);
  cleanups.push(() => server.close());
  const store = createMemoryHostKeyStore();
  const probe = createSandboxConnection(
    sshMachine({ host: "127.0.0.1", port: server.port, hostKeys: store }),
  );
  await probe.exec("echo probe");
  probe.close();
  const pinned = (await store.get("127.0.0.1"))!;
  return { port: server.port, fingerprint: `SHA256:${pinned.slice(7).replace(/=+$/, "")}` };
}

function fakeInstabox(ssh: { port: number; fingerprint: string }) {
  const machines = new Map<string, InstaboxMachineInfo>();
  const upcoming = new Map<string, InstaboxState[]>();
  const calls: string[] = [];
  let made = 0;
  const notFound = (id: string) => new InstaboxApiError(404, "not_found", `no ${id}`);
  const api: InstaboxApi = {
    async findByName(name) {
      calls.push(`find ${name}`);
      return [...machines.values()].find((m) => m.name === name);
    },
    async create(name, templateId) {
      const machine = { id: `m_${++made}`, name, state: "running" as const };
      calls.push(`create ${name} ${templateId} -> ${machine.id}`);
      machines.set(machine.id, machine);
      return { ...machine };
    },
    async get(id) {
      calls.push(`get ${id}`);
      const machine = machines.get(id);
      const next = upcoming.get(id)?.shift();
      if (machine && next) machine.state = next;
      return machine && { ...machine };
    },
    async wake(id) {
      calls.push(`wake ${id}`);
      const machine = machines.get(id);
      if (!machine) throw notFound(id);
      if (machine.state !== "running")
        throw new InstaboxApiError(409, "operation_conflict", "manually paused");
      return { ...machine };
    },
    async start(id) {
      calls.push(`start ${id}`);
      const machine = machines.get(id);
      if (!machine) throw notFound(id);
      machine.state = "running";
      return { ...machine };
    },
    async sshLogin(id) {
      calls.push(`ssh-token ${id}`);
      return {
        host: "127.0.0.1",
        port: ssh.port,
        token: "ibssh_abcdefghijklmnopqrstuvwxyz",
        hostKeyFingerprint: ssh.fingerprint,
      };
    },
  };
  return {
    api,
    calls,
    add(id: string, name: string, state: InstaboxState) {
      machines.set(id, { id, name, state });
    },
    remove(id: string) {
      machines.delete(id);
    },
    queue(id: string, states: InstaboxState[]) {
      upcoming.set(id, states);
    },
  };
}

describe("the Instabox sandbox machine", () => {
  it("creates the machine when none has its name, then runs commands over SSH", async () => {
    const instabox = fakeInstabox(await sshServer());
    const connection = createSandboxConnection(
      instaboxMachine({ api: instabox.api, name: "tiny-agents" }),
    );
    cleanups.push(() => connection.close());

    const result = await connection.exec("echo hello from instabox");

    expect(result.stdout.toString()).toBe("hello from instabox");
    expect(instabox.calls).toEqual([
      "find tiny-agents",
      "create tiny-agents agent-browser -> m_1",
      "wake m_1",
      "ssh-token m_1",
    ]);
  });

  it("starts a machine the owner paused before it dials", async () => {
    const instabox = fakeInstabox(await sshServer());
    instabox.add("m_paused", "tiny-agents", "suspended");
    const connection = createSandboxConnection(
      instaboxMachine({ api: instabox.api, name: "tiny-agents" }),
    );
    cleanups.push(() => connection.close());

    expect((await connection.exec("echo awake")).stdout.toString()).toBe("awake");
    expect(instabox.calls).toEqual([
      "find tiny-agents",
      "wake m_paused",
      "get m_paused",
      "start m_paused",
      "ssh-token m_paused",
    ]);
  });

  it("finds the machine by name again when the one it used is deleted", async () => {
    const instabox = fakeInstabox(await sshServer());
    instabox.add("m_old", "tiny-agents", "running");
    const machine = instaboxMachine({ api: instabox.api, name: "tiny-agents" });
    const first = createSandboxConnection(machine);
    await first.exec("echo first");
    first.close();
    instabox.remove("m_old");
    instabox.calls.length = 0;
    const second = createSandboxConnection(machine);
    cleanups.push(() => second.close());

    expect((await second.exec("echo second")).stdout.toString()).toBe("second");
    expect(instabox.calls).toEqual([
      "wake m_old",
      "find tiny-agents",
      "create tiny-agents agent-browser -> m_1",
      "wake m_1",
      "ssh-token m_1",
    ]);
  });

  it("waits while the machine is busy starting, then dials", async () => {
    const instabox = fakeInstabox(await sshServer());
    instabox.add("m_busy", "tiny-agents", "starting");
    instabox.queue("m_busy", ["starting", "running"]);
    const naps: number[] = [];
    const connection = createSandboxConnection(
      instaboxMachine({
        api: instabox.api,
        name: "tiny-agents",
        pollMs: 2_000,
        sleep: async (ms) => void naps.push(ms),
      }),
    );
    cleanups.push(() => connection.close());

    expect((await connection.exec("echo up")).stdout.toString()).toBe("up");
    expect(naps).toEqual([2_000]);
    expect(instabox.calls).toEqual([
      "find tiny-agents",
      "wake m_busy",
      "get m_busy",
      "get m_busy",
      "ssh-token m_busy",
    ]);
  });

  it("gives up on a machine that stays busy, and points at the dashboard", async () => {
    const instabox = fakeInstabox(await sshServer());
    instabox.add("m_stuck", "tiny-agents", "resuming");
    let clock = 0;
    const connection = createSandboxConnection(
      instaboxMachine({
        api: instabox.api,
        name: "tiny-agents",
        settleTimeoutMs: 120_000,
        now: () => (clock += 50_000),
        sleep: async () => {},
      }),
    );
    cleanups.push(() => connection.close());

    await expect(connection.exec("echo hi")).rejects.toThrow(
      "The Instabox sandbox tiny-agents has been resuming for over 2 minutes. Check it in the Instabox dashboard.",
    );
  });

  it("does not ask to try again when the machine is broken", async () => {
    const instabox = fakeInstabox(await sshServer());
    instabox.add("m_bad", "tiny-agents", "error");
    const connection = createSandboxConnection(
      instaboxMachine({ api: instabox.api, name: "tiny-agents" }),
    );
    cleanups.push(() => connection.close());

    await expect(connection.exec("echo hi")).rejects.toThrow(
      "The Instabox sandbox tiny-agents is error and won't recover on its own. Fix or delete it in the Instabox dashboard; the app creates a new one named tiny-agents once it is gone.",
    );
  });

  it("refuses a server whose host key is not the one Instabox reported", async () => {
    const ssh = await sshServer();
    const instabox = fakeInstabox({
      port: ssh.port,
      fingerprint: "SHA256:DQYkbhc9iBYcfVvhXZBsT9qhzAyLvLIyjmm57Vimfxk",
    });
    const connection = createSandboxConnection(
      instaboxMachine({ api: instabox.api, name: "tiny-agents" }),
    );
    cleanups.push(() => connection.close());

    await expect(connection.exec("echo hi")).rejects.toThrow(/host key changed/i);
  });

  it("turns Instabox's fingerprint into the form the connection pins", () => {
    expect(instaboxHostKeyHash("SHA256:DQYkbhc9iBYcfVvhXZBsT9qhzAyLvLIyjmm57Vimfxk")).toBe(
      "sha256:DQYkbhc9iBYcfVvhXZBsT9qhzAyLvLIyjmm57Vimfxk=",
    );
  });
});

interface Seen {
  method: string;
  url: string;
  authorization?: string;
  idempotencyKey?: string;
  body: string;
}

async function instaboxServer(
  answer: (seen: Seen, res: ServerResponse) => void,
): Promise<{ baseUrl: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server: Server = createServer((req: IncomingMessage, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const entry: Seen = {
        method: req.method!,
        url: req.url!,
        authorization: req.headers.authorization,
        idempotencyKey: req.headers["idempotency-key"] as string | undefined,
        body,
      };
      seen.push(entry);
      answer(entry, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => server.close());
  return { baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen };
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

describe("the Instabox HTTP API", () => {
  it("creates with an idempotency key, waits for the operation and reads the machine", async () => {
    let polls = 0;
    const { baseUrl, seen } = await instaboxServer((req, res) => {
      if (req.method === "POST" && req.url === "/v1/machines")
        return json(res, 202, { id: "op_1", machineId: "m_new", type: "create", state: "queued" });
      if (req.url === "/v1/operations/op_1?wait=25s") {
        polls++;
        const state = polls < 2 ? "running" : "succeeded";
        return json(res, 200, { id: "op_1", machineId: "m_new", type: "create", state });
      }
      if (req.url === "/v1/machines/m_new")
        return json(res, 200, { id: "m_new", name: "tiny-agents", state: "running", spec: {} });
      json(res, 404, { error: { code: "not_found", message: req.url } });
    });
    const api = instaboxHttpApi({ apiKey: "ibk_test", baseUrl });

    const machine = await api.create("tiny-agents", "agent-browser");

    expect(machine).toEqual({ id: "m_new", name: "tiny-agents", state: "running" });
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      "POST /v1/machines",
      "GET /v1/operations/op_1?wait=25s",
      "GET /v1/operations/op_1?wait=25s",
      "GET /v1/machines/m_new",
    ]);
    expect(seen[0]!.body).toBe('{"name":"tiny-agents","templateId":"agent-browser"}');
    expect(seen[0]!.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(seen.every((s) => s.authorization === "Bearer ibk_test")).toBe(true);
  });

  it("says why when an operation fails", async () => {
    const { baseUrl } = await instaboxServer((req, res) => {
      if (req.url === "/v1/machines/m_1/start")
        return json(res, 202, { id: "op_2", machineId: "m_1", type: "start", state: "queued" });
      json(res, 200, {
        id: "op_2",
        machineId: "m_1",
        type: "start",
        state: "failed",
        error: { code: "no_capacity", message: "no host has room" },
      });
    });
    const api = instaboxHttpApi({ apiKey: "ibk_test", baseUrl });

    await expect(api.start("m_1")).rejects.toThrow(
      "Instabox could not start the sandbox m_1: no host has room",
    );
  });

  it("stops waiting for an operation that never finishes", async () => {
    const { baseUrl } = await instaboxServer((req, res) => {
      if (req.url === "/v1/machines/m_1/start")
        return json(res, 202, { id: "op_3", machineId: "m_1", type: "start", state: "queued" });
      json(res, 200, { id: "op_3", machineId: "m_1", type: "start", state: "running" });
    });
    let clock = 0;
    const api = instaboxHttpApi({
      apiKey: "ibk_test",
      baseUrl,
      operationTimeoutMs: 120_000,
      now: () => (clock += 50_000),
    });

    await expect(api.start("m_1")).rejects.toThrow(
      "Instabox did not finish start on the sandbox m_1 within 2 minutes. Check the machine in the Instabox dashboard.",
    );
  });

  it("stops waiting for a request Instabox never answers", async () => {
    const { baseUrl } = await instaboxServer(() => {});
    const api = instaboxHttpApi({ apiKey: "ibk_test", baseUrl, requestTimeoutMs: 100 });

    await expect(api.wake("m_1")).rejects.toThrow(
      "Instabox did not answer POST /v1/machines/m_1/wake within 0.1 seconds.",
    );
  });

  it("finds a machine by name across pages, and reads a missing one as absent", async () => {
    const { baseUrl } = await instaboxServer((req, res) => {
      if (req.url === "/v1/machines")
        return json(res, 200, {
          machines: [{ id: "m_a", name: "other", state: "running" }],
          nextCursor: "c2",
        });
      if (req.url === "/v1/machines?cursor=c2")
        return json(res, 200, {
          machines: [{ id: "m_b", name: "tiny-agents", state: "stopped" }],
          nextCursor: null,
        });
      json(res, 404, { error: { code: "not_found", message: "gone" } });
    });
    const api = instaboxHttpApi({ apiKey: "ibk_test", baseUrl });

    expect(await api.findByName("tiny-agents")).toEqual({
      id: "m_b",
      name: "tiny-agents",
      state: "stopped",
    });
    expect(await api.get("m_gone")).toBeUndefined();
  });

  it("mints an SSH token without an idempotency key and keeps only the login", async () => {
    const { baseUrl, seen } = await instaboxServer((_req, res) =>
      json(res, 201, {
        id: "cn_1",
        name: "tiny-agents",
        machineId: "m_1",
        host: "ssh.instabox.sh",
        port: 2222,
        token: "ibssh_abcdefghijklmnopqrstuvwxyz",
        command: "ssh -p 2222 ibssh_abcdefghijklmnopqrstuvwxyz@ssh.instabox.sh",
        hostKeyFingerprint: "SHA256:DQYkbhc9iBYcfVvhXZBsT9qhzAyLvLIyjmm57Vimfxk",
      }),
    );
    const api = instaboxHttpApi({ apiKey: "ibk_test", baseUrl });

    expect(await api.sshLogin("m_1")).toEqual({
      host: "ssh.instabox.sh",
      port: 2222,
      token: "ibssh_abcdefghijklmnopqrstuvwxyz",
      hostKeyFingerprint: "SHA256:DQYkbhc9iBYcfVvhXZBsT9qhzAyLvLIyjmm57Vimfxk",
    });
    expect(seen[0]!.url).toBe("/v1/machines/m_1/ssh-tokens");
    expect(seen[0]!.idempotencyKey).toBeUndefined();
    expect(seen[0]!.body).toBe('{"name":"tiny-agents","ttlSeconds":604800}');
  });
});

describe("the Instabox place's settings", () => {
  afterEach(() => {
    for (const key of ["instaboxApiKey", "instaboxMachine", "instaboxTemplate"])
      savePlaceSetting(key, "");
  });

  it("is installed as a plugin, chosen in Settings, and names the machine tiny-agents unless told otherwise", () => {
    savePlaceSetting("sandboxProvider", "instabox");
    savePlaceSetting("instaboxApiKey", "ibk_test");
    const env = appEnv({ NODE_ENV: "production" });
    try {
      expect(sandboxConfigured(env)).toBe(true);
      expect(sandboxPublicKey(env)).toBeNull();
      expect(sandboxConnection(env)?.host).toBe("instabox:tiny-agents");
      savePlaceSetting("instaboxMachine", "bots");
      expect(sandboxConnection(env)?.host).toBe("instabox:bots");
    } finally {
      savePlaceSetting("sandboxProvider", "");
    }
  });

  it("keeps the API key sealed, and lists it with its label for Settings", () => {
    savePlaceSetting("instaboxApiKey", "ibk_secret_value");
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:instaboxApiKey")).get();
    expect(row?.value).not.toContain("ibk_secret_value");
    expect(placeSettingViews().find((o) => o.key === "instaboxApiKey")).toEqual({
      key: "instaboxApiKey",
      secret: true,
      value: null,
      set: true,
      env: null,
      field: {
        socket: "sandbox",
        place: "instabox",
        label: "Instabox API key",
        hint: "A key from the Instabox dashboard with machines:read and machines:write. It stays in this app.",
        placeholder: null,
      },
      core: null,
    });
  });

  it("refuses a key or machine name Instabox would not take", () => {
    expect(() => savePlaceSetting("instaboxApiKey", "sk-live-123")).toThrow(
      "This is not an Instabox API key, which starts ibk_.",
    );
    expect(() => savePlaceSetting("instaboxMachine", "My Box")).toThrow(
      '"My Box" is not a machine name: lowercase letters, digits and -, starting with a letter or digit.',
    );
  });

  it("is not configured without an API key, and names it on first use, instead of failing to start", async () => {
    savePlaceSetting("sandboxProvider", "instabox");
    try {
      expect(sandboxConfigured(appEnv())).toBe(false);
      const connection = sandboxConnection(appEnv());
      await expect(connection!.exec("true")).rejects.toThrow(
        "The sandbox runs on Instabox but has no API key. Add it in Settings → Features → Sandbox.",
      );
      connection!.close();
    } finally {
      savePlaceSetting("sandboxProvider", "");
    }
  });
});
