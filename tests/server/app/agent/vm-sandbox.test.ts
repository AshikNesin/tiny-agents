import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  resetSandboxHostKeysForTests,
  sandboxConnection,
  sandboxHostKeys,
} from "../../../../apps/web/src/server/api/sandbox/sandbox-host";
import {
  vmEndpoint,
  vmHost,
  vmPlace,
  vmPrivateKey,
  vmPublicKey,
  writeVmPublicKey,
} from "../../../../apps/web/src/server/api/vm-sandbox/vm-sandbox.place";
import { sshPublicKey } from "../../../../packages/sandbox-sdk/src/ssh/keys";
import { placeSettings } from "../../../../apps/web/src/server/api/options/place-settings";
import { appEnv, type AppEnv } from "../../../../apps/web/src/server/env";
import { db, kv } from "../../../../apps/web/src/server/db";

const vm = (env: AppEnv) => placeSettings(vmPlace, env);

describe("vmHost", () => {
  it("uses an explicit host anywhere, unquoted", () => {
    expect(vmHost(vm(appEnv({ SANDBOX_HOST: "100.77.69.117", NODE_ENV: "development" })))).toBe(
      "100.77.69.117",
    );
    expect(vmHost(vm(appEnv({ SANDBOX_HOST: '"my-vm"', NODE_ENV: "production" })))).toBe("my-vm");
  });

  it("has no default host in production: the host is set in Settings → Features", () => {
    expect(vmHost(vm(appEnv({ NODE_ENV: "production" })))).toBeUndefined();
    expect(vmHost(vm(appEnv({ SANDBOX_HOST: "", NODE_ENV: "production" })))).toBeUndefined();
  });

  it("means no sandbox elsewhere when unset or empty", () => {
    expect(vmHost(vm(appEnv({ NODE_ENV: "development" })))).toBeUndefined();
    expect(vmHost(vm(appEnv({ SANDBOX_HOST: "  ", NODE_ENV: "test" })))).toBeUndefined();
  });
});

describe("vmEndpoint", () => {
  it("is one endpoint with one host-key store for every SSH user", () => {
    resetSandboxHostKeysForTests();
    const env = appEnv({
      SANDBOX_HOST: "vm",
      SANDBOX_PORT: "2222",
      SANDBOX_USER: '"ops"',
      NODE_ENV: "test",
    });
    const first = vmEndpoint(vm(env), sandboxHostKeys());
    const second = vmEndpoint(vm(env), sandboxHostKeys());
    expect(first).toMatchObject({ host: "vm", port: 2222, user: "ops" });
    expect(first?.hostKeys).toBe(second?.hostKeys);
    expect(vmEndpoint(vm(appEnv({ NODE_ENV: "development" })), sandboxHostKeys())).toBeUndefined();
  });
});

describe("sandboxConnection", () => {
  it("is one connection per endpoint, shared by every SSH user, and none without a host", () => {
    resetSandboxHostKeysForTests();
    const env = appEnv({ SANDBOX_HOST: "vm", SANDBOX_PORT: "2222", NODE_ENV: "test" });
    const first = sandboxConnection(env);
    expect(first?.host).toBe("vm");
    expect(sandboxConnection({ ...env })).toBe(first);
    expect(sandboxConnection({ ...env, SANDBOX_PORT: "2223" })).not.toBe(first);
    expect(sandboxConnection(appEnv({ NODE_ENV: "development" }))).toBeUndefined();
    resetSandboxHostKeysForTests();
  });
});

describe("vmPrivateKey", () => {
  const dropMadeKey = () => {
    db.delete(kv).where(eq(kv.key, "OPTION:sandboxSshKey")).run();
    resetSandboxHostKeysForTests();
  };
  beforeEach(dropMadeKey);
  afterEach(dropMadeKey);

  const PEM =
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaA==\n-----END OPENSSH PRIVATE KEY-----\n";

  it("uses a key the app made when none is set, which Tailscale SSH also accepts", () => {
    const made = vmPrivateKey(vm(appEnv({ SANDBOX_HOST: "vm" })));
    expect(made).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----/);
    expect(vmEndpoint(vm(appEnv({ SANDBOX_HOST: "vm" })), sandboxHostKeys())?.privateKey).toBe(
      made,
    );
  });

  it("takes an inline key, with \\n escapes from a one-line env file", () => {
    const oneLine = PEM.trim().replaceAll("\n", "\\n");
    expect(vmPrivateKey(vm(appEnv({ SANDBOX_SSH_KEY: `"${oneLine}"` })))).toBe(PEM);
  });

  it("reads a key file, and the endpoint carries it to every SSH user", () => {
    resetSandboxHostKeysForTests();
    const dir = mkdtempSync(join(tmpdir(), "sandbox-key-"));
    try {
      const file = join(dir, "id_ed25519");
      writeFileSync(file, PEM);
      const env = appEnv({
        SANDBOX_HOST: "127.0.0.1",
        SANDBOX_PORT: "2222",
        SANDBOX_SSH_KEY_FILE: file,
      });
      expect(vmEndpoint(vm(env), sandboxHostKeys())).toMatchObject({
        host: "127.0.0.1",
        port: 2222,
        privateKey: PEM,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("logs an unreadable key file once instead of throwing", () => {
    resetSandboxHostKeysForTests();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const env = appEnv({ SANDBOX_SSH_KEY_FILE: join(tmpdir(), "no-such-sandbox-key") });
      expect(vmPrivateKey(vm(env))).toBeUndefined();
      expect(vmPrivateKey(vm(env))).toBeUndefined();
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]![0])).toContain("pnpm sandbox:up");
    } finally {
      error.mockRestore();
    }
  });
});

describe("writeVmPublicKey", () => {
  it("writes the app's public key where a sandbox container reads it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sandbox-pub-"));
    try {
      const file = join(dir, "keys", "authorized_keys");
      writeVmPublicKey(vm(appEnv({ SANDBOX_PUBLIC_KEY_FILE: file })));
      const written = readFileSync(file, "utf8");
      expect(written).toMatch(/^ssh-ed25519 \S+ tiny-agents\n$/);
      expect(written.trim()).toBe(vmPublicKey(vm(appEnv({}))));
    } finally {
      rmSync(dir, { recursive: true, force: true });
      db.delete(kv).where(eq(kv.key, "OPTION:sandboxSshKey")).run();
    }
  });
});

describe("the VM place's settings input", () => {
  it("reads the host, port and user it is given, not its own store", () => {
    const given: Record<string, string> = {
      sandboxHost: "given-vm",
      sandboxPort: "2200",
      sandboxUser: "ops",
    };
    const input = {
      env: appEnv({ NODE_ENV: "production", SANDBOX_SSH_KEY_FILE: "/keys/id" }),
      setting: (key: string) => given[key],
      stored: () => false,
      save: () => {},
    };

    expect(vmPlace.setupHint(input)).toBeUndefined();
    expect(vmPlace.editor?.(input)).toEqual({
      host: "given-vm",
      user: "ops",
      port: 2200,
      keyFile: "/keys/id",
    });
  });

  it("saves the key it makes through the input, and keeps one it cannot read", () => {
    const saved = new Map<string, string>();
    const input = {
      env: appEnv({}),
      setting: () => undefined,
      stored: (key: string) => saved.has(key),
      save: (key: string, value: string) => void saved.set(key, value),
    };

    const publicKey = vmPlace.publicKey?.(input);

    expect([...saved.keys()]).toEqual(["sandboxSshKey"]);
    expect(publicKey).toBe(sshPublicKey(saved.get("sandboxSshKey")!));
    expect(vmPlace.publicKey?.(input)).toBeNull();
    expect(saved.size).toBe(1);
  });
});
