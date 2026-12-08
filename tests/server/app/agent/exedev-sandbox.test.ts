import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  exedevHttpApi,
  exedevMachine,
  exedevSshKey,
  type ExedevApi,
  type ExedevVm,
} from "../../../../packages/sandbox-sdk/src/subpaths/exedev";
import { sshPublicKey } from "../../../../packages/sandbox-sdk/src/ssh/keys";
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
import { computerSetupHint } from "../../../../apps/web/src/server/api/bots/computer.sessions";
import { browserLiveViewHint } from "../../../../apps/web/src/server/api/bots/browser.sessions";
import { db, kv } from "../../../../apps/web/src/server/db";
import {
  closeAgentRuntime,
  openAgentRuntime,
} from "../../../../apps/web/src/server/api/bots/bots.runtime";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

const TOKEN = "exe1.test-token";

const echo: ExecHandler = (command) =>
  command.startsWith("echo ") ? { stdout: command.slice(5) } : { stdout: "" };

async function vmServer(vm: string) {
  const server = await startFakeSandboxServer(echo, null, {
    authorizedKey: exedevSshKey(TOKEN, vm).publicKey,
  });
  cleanups.push(() => server.close());
  return server.port;
}

function fakeExedev() {
  const vms: ExedevVm[] = [];
  const keys = new Map<string, string>();
  const calls: string[] = [];
  const upcoming = new Map<string, string[]>();
  let made = 0;
  const api: ExedevApi = {
    async list() {
      calls.push("ls");
      for (const vm of vms) {
        const next = upcoming.get(vm.vm_name)?.shift();
        if (next) vm.status = next;
      }
      return vms.map((vm) => ({ ...vm }));
    },
    async create(tag) {
      const vm = { vm_name: `vm-${++made}`, ssh_dest: "127.0.0.1", status: "running", tags: [tag] };
      calls.push(`new --tag=${tag} -> ${vm.vm_name}`);
      vms.push(vm);
    },
    async resume(name) {
      calls.push(`resume ${name}`);
    },
    async addVmKey(name, publicKey) {
      calls.push(`ssh-key add --vm=${name}`);
      keys.set(name, publicKey);
    },
  };
  return {
    api,
    calls,
    keys,
    add(vm: ExedevVm) {
      vms.push(vm);
    },
    queue(name: string, states: string[]) {
      upcoming.set(name, states);
    },
  };
}

describe("the exe.dev SSH key", () => {
  it("matches the key Python's HKDF and ed25519 derive, is the same for one token and VM, and differs for another VM", () => {
    const key = exedevSshKey(TOKEN, "bots");

    expect(key.publicKey).toBe(
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIEVKVh5DYgeuUC+JQrNxdNOY8xyFNrp9KKTVI+Ir2YL tiny-agents-bots",
    );
    expect(exedevSshKey(TOKEN, "bots")).toEqual(key);
    expect(exedevSshKey(TOKEN, "other").publicKey).not.toBe(key.publicKey);
    expect(sshPublicKey(key.privateKey, "tiny-agents-bots")).toBe(key.publicKey);
  });
});

describe("the exe.dev sandbox machine", () => {
  it("creates a tagged VM when there is none, registers its key, then runs commands over SSH", async () => {
    const exedev = fakeExedev();
    const port = await vmServer("vm-1");
    const connection = createSandboxConnection(
      exedevMachine({ api: exedev.api, token: TOKEN, port }),
    );
    cleanups.push(() => connection.close());

    const result = await connection.exec("echo hello from exe.dev");

    expect(result.stdout.toString()).toBe("hello from exe.dev");
    expect(exedev.calls).toEqual([
      "ls",
      "new --tag=tiny-agents -> vm-1",
      "ls",
      "ssh-key add --vm=vm-1",
    ]);
    expect(exedev.keys.get("vm-1")).toBe(exedevSshKey(TOKEN, "vm-1").publicKey);
  });

  it("uses the VM already tagged tiny-agents, and registers the key once", async () => {
    const exedev = fakeExedev();
    exedev.add({
      vm_name: "mine",
      ssh_dest: "127.0.0.1",
      status: "running",
      tags: ["tiny-agents"],
    });
    exedev.add({ vm_name: "other", ssh_dest: "elsewhere", status: "running", tags: [] });
    const machine = exedevMachine({ api: exedev.api, token: TOKEN, port: await vmServer("mine") });
    const first = createSandboxConnection(machine);
    await first.exec("echo one");
    first.close();
    const second = createSandboxConnection(machine);
    cleanups.push(() => second.close());

    expect((await second.exec("echo two")).stdout.toString()).toBe("two");
    expect(exedev.calls).toEqual(["ls", "ssh-key add --vm=mine", "ls"]);
  });

  it("resumes a paused VM and waits for it to run before it dials", async () => {
    const exedev = fakeExedev();
    exedev.add({
      vm_name: "sleepy",
      ssh_dest: "127.0.0.1",
      status: "paused",
      tags: ["tiny-agents"],
    });
    const naps: number[] = [];
    const connection = createSandboxConnection(
      exedevMachine({
        api: exedev.api,
        token: TOKEN,
        port: await vmServer("sleepy"),
        sleep: async (ms) => void naps.push(ms),
      }),
    );
    cleanups.push(() => connection.close());
    exedev.queue("sleepy", ["", "resuming", "running"]);

    expect((await connection.exec("echo awake")).stdout.toString()).toBe("awake");
    expect(naps).toEqual([2_000]);
    expect(exedev.calls).toEqual(["ls", "resume sleepy", "ls", "ls", "ssh-key add --vm=sleepy"]);
  });

  it("gives up on a VM that never runs, and points at exe.dev", async () => {
    const exedev = fakeExedev();
    exedev.add({
      vm_name: "stuck",
      ssh_dest: "127.0.0.1",
      status: "starting",
      tags: ["tiny-agents"],
    });
    let clock = 0;
    const connection = createSandboxConnection(
      exedevMachine({
        api: exedev.api,
        token: TOKEN,
        settleTimeoutMs: 120_000,
        now: () => (clock += 50_000),
        sleep: async () => {},
      }),
    );
    cleanups.push(() => connection.close());

    await expect(connection.exec("echo hi")).rejects.toThrow(
      "The exe.dev VM stuck has been starting for over 2 minutes. Check it at exe.dev.",
    );
  });

  it("asks for a name when several VMs carry the tag, and names a missing VM", async () => {
    const exedev = fakeExedev();
    exedev.add({ vm_name: "a", ssh_dest: "a.exe.xyz", status: "running", tags: ["tiny-agents"] });
    exedev.add({ vm_name: "b", ssh_dest: "b.exe.xyz", status: "running", tags: ["tiny-agents"] });
    const several = createSandboxConnection(exedevMachine({ api: exedev.api, token: TOKEN }));
    const missing = createSandboxConnection(
      exedevMachine({ api: exedev.api, token: TOKEN, vm: "gone" }),
    );
    cleanups.push(
      () => several.close(),
      () => missing.close(),
    );

    await expect(several.exec("true")).rejects.toThrow(
      "2 exe.dev VMs are tagged tiny-agents (a, b). Name the one to use in Settings.",
    );
    await expect(missing.exec("true")).rejects.toThrow(
      "The token sees no exe.dev VM named gone. Check the name in Settings; a token made with --tag=tiny-agents sees only VMs with that tag. Or empty the name to use the VM tagged tiny-agents.",
    );
  });
});

interface Seen {
  method: string;
  url: string;
  authorization?: string;
  body: string;
}

async function exedevServer(
  answer: (seen: Seen, res: ServerResponse) => void,
): Promise<{ baseUrl: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server: Server = createServer((req: IncomingMessage, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const entry = {
        method: req.method!,
        url: req.url!,
        authorization: req.headers.authorization,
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

describe("the exe.dev HTTP API", () => {
  it("sends each command as the body of POST /exec and reads ls --json as exe.dev answers it", async () => {
    const { baseUrl, seen } = await exedevServer((_req, res) =>
      json(res, 200, {
        vms: [
          {
            vm_name: "tiny-agents",
            ssh_dest: "tiny-agents.exe.xyz",
            status: "running",
            tags: ["tiny-agents"],
            region: "sgp",
            image: "boldsoftware/exeuntu",
            access: { admin: true, shell: true, web: true },
          },
        ],
      }),
    );
    const api = exedevHttpApi({ token: TOKEN, baseUrl });

    expect(await api.list()).toEqual([
      {
        vm_name: "tiny-agents",
        ssh_dest: "tiny-agents.exe.xyz",
        status: "running",
        tags: ["tiny-agents"],
      },
    ]);
    await api.create("tiny-agents");
    await api.resume("bots");
    expect(seen).toEqual([
      { method: "POST", url: "/exec", authorization: `Bearer ${TOKEN}`, body: "ls --json" },
      {
        method: "POST",
        url: "/exec",
        authorization: `Bearer ${TOKEN}`,
        body: "new --json --no-email --tag=tiny-agents",
      },
      {
        method: "POST",
        url: "/exec",
        authorization: `Bearer ${TOKEN}`,
        body: "resume --json bots",
      },
    ]);
  });

  it("adds the key for one VM, and takes a key exe.dev already has as added", async () => {
    let adds = 0;
    const { baseUrl, seen } = await exedevServer((_req, res) =>
      ++adds === 1
        ? json(res, 200, { name: "k", status: "added" })
        : json(res, 422, { error: "this SSH key is already associated with your account" }),
    );
    const api = exedevHttpApi({ token: TOKEN, baseUrl });

    await api.addVmKey("bots", "ssh-ed25519 AAAA tiny-agents-bots");
    await api.addVmKey("bots", "ssh-ed25519 AAAA tiny-agents-bots");

    expect(seen.map((s) => s.body)).toEqual([
      "ssh-key add --json --vm=bots 'ssh-ed25519 AAAA tiny-agents-bots'",
      "ssh-key add --json --vm=bots 'ssh-ed25519 AAAA tiny-agents-bots'",
    ]);
  });

  it("refuses a VM name or key that would change the command, and sends nothing", async () => {
    const { baseUrl, seen } = await exedevServer((_req, res) => json(res, 200, {}));
    const api = exedevHttpApi({ token: TOKEN, baseUrl });

    await expect(api.resume("bots; rm bots")).rejects.toThrow(
      '"bots; rm bots" is not a VM name exe.dev takes, so it was not sent.',
    );
    await expect(api.addVmKey("bots", "ssh-ed25519 AAAA' x")).rejects.toThrow(
      `"ssh-ed25519 AAAA' x" is not an SSH public key exe.dev takes, so it was not sent.`,
    );
    expect(seen).toEqual([]);
  });

  it("says which command the token does not allow, and how to fix it", async () => {
    const { baseUrl } = await exedevServer((_req, res) =>
      json(res, 403, { error: "command not allowed by token permissions" }),
    );
    const api = exedevHttpApi({ token: TOKEN, baseUrl });

    await expect(api.resume("bots")).rejects.toThrow(
      "exe.dev resume answered 403: command not allowed by token permissions. The token does not allow resume: make one with --cmds='ls,new,resume,ssh-key add'.",
    );
  });

  it("stops waiting for a command exe.dev never answers", async () => {
    const { baseUrl } = await exedevServer(() => {});
    const api = exedevHttpApi({ token: TOKEN, baseUrl, requestTimeoutMs: 100 });

    await expect(api.list()).rejects.toThrow("exe.dev did not answer ls within 0.1 seconds.");
  });
});

describe("the exe.dev place's settings", () => {
  afterEach(() => {
    for (const key of ["exedevToken", "exedevVm"]) savePlaceSetting(key, "");
  });

  it("is installed as a plugin, chosen in Settings, and uses the tagged VM unless told a name", () => {
    savePlaceSetting("sandboxProvider", "exedev");
    savePlaceSetting("exedevToken", TOKEN);
    const env = appEnv({ NODE_ENV: "production" });
    try {
      expect(sandboxConfigured(env)).toBe(true);
      expect(sandboxPublicKey(env)).toBeNull();
      expect(sandboxConnection(env)?.host).toBe("exedev:tiny-agents");
      savePlaceSetting("exedevVm", "bots");
      expect(sandboxConnection(env)?.host).toBe("exedev:bots");
    } finally {
      savePlaceSetting("sandboxProvider", "");
    }
  });

  it("keeps the token sealed, and lists it with its label for Settings", () => {
    savePlaceSetting("exedevToken", "exe1.secret-value");
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:exedevToken")).get();
    expect(row?.value).not.toContain("exe1.secret-value");
    expect(placeSettingViews().find((o) => o.key === "exedevToken")).toMatchObject({
      key: "exedevToken",
      secret: true,
      value: null,
      set: true,
      field: { socket: "sandbox", place: "exedev", label: "exe.dev API token" },
    });
  });

  it("refuses a token or VM name exe.dev would not take", () => {
    expect(() => savePlaceSetting("exedevToken", "ibk_123")).toThrow(
      "This is not an exe.dev API token, which starts exe0. or exe1.",
    );
    expect(() => savePlaceSetting("exedevVm", "My VM")).toThrow(
      '"My VM" is not a VM name: lowercase letters, digits and -, starting with a letter or digit.',
    );
  });

  it("is not configured without a token, and names it on first use, instead of failing to start", async () => {
    savePlaceSetting("sandboxProvider", "exedev");
    try {
      expect(sandboxConfigured(appEnv())).toBe(false);
      const connection = sandboxConnection(appEnv());
      await expect(connection!.exec("true")).rejects.toThrow(
        "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
      );
      connection!.close();
    } finally {
      savePlaceSetting("sandboxProvider", "");
    }
  });

  it("asks for the missing token in the sandbox, coding and code toolkits, which are not ready", async () => {
    savePlaceSetting("sandboxProvider", "exedev");
    try {
      const runtime = await openAgentRuntime({
        storePath: ":memory:",
        env: {},
        models: "scripted",
      });
      const hints = Object.fromEntries(
        runtime
          .listCapabilities()
          .filter((c) => ["sandbox", "coding", "code"].includes(c.id))
          .map((c) => [c.id, c.setupHint]),
      );
      expect(hints).toEqual({
        sandbox:
          "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
        coding:
          "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
        code: "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
      });
    } finally {
      await closeAgentRuntime();
      savePlaceSetting("sandboxProvider", "");
    }
  });

  it("asks for the missing token where the computer and the live browser say how to set them up", () => {
    savePlaceSetting("sandboxProvider", "exedev");
    const env = appEnv({ BROWSER_PROVIDER: "", BROWSER_EXECUTABLE_PATH: "", BROWSER_CDP_URL: "" });
    try {
      expect(computerSetupHint(env)).toBe(
        "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
      );
      expect(browserLiveViewHint(env)).toBe(
        "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox.",
      );
    } finally {
      savePlaceSetting("sandboxProvider", "");
    }
  });
});
