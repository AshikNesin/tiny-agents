import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  instaboxSettings,
  resetSandboxHostKeysForTests,
  sandboxConfigured,
  sandboxConnection,
  sandboxEndpoint,
  sandboxHost,
  sandboxPrivateKey,
  sandboxPublicKey,
  writeSandboxPublicKey,
} from "../../../../apps/web/src/server/api/sandbox/sandbox-host";
import { appEnv } from "../../../../apps/web/src/server/env";
import { listOptions, saveOption } from "../../../../apps/web/src/server/api/options/options";
import type { OptionKey } from "../../../../apps/web/src/shared/api/options";

const INSTABOX_OPTIONS: OptionKey[] = [
  "sandboxProvider",
  "sandboxInstaboxApiKey",
  "sandboxInstaboxMachine",
  "sandboxInstaboxTemplate",
];
import { db, kv } from "../../../../apps/web/src/server/db";
import { eq } from "drizzle-orm";

describe("sandboxHost", () => {
  it("uses an explicit host anywhere, unquoted", () => {
    expect(sandboxHost(appEnv({ SANDBOX_HOST: "100.77.69.117", NODE_ENV: "development" }))).toBe(
      "100.77.69.117",
    );
    expect(sandboxHost(appEnv({ SANDBOX_HOST: '"my-vm"', NODE_ENV: "production" }))).toBe("my-vm");
  });

  it("has no default host in production: the host is set in Settings → Features", () => {
    expect(sandboxHost(appEnv({ NODE_ENV: "production" }))).toBeUndefined();
    expect(sandboxHost(appEnv({ SANDBOX_HOST: "", NODE_ENV: "production" }))).toBeUndefined();
  });

  it("means no sandbox elsewhere when unset or empty", () => {
    expect(sandboxHost(appEnv({ NODE_ENV: "development" }))).toBeUndefined();
    expect(sandboxHost(appEnv({ SANDBOX_HOST: "  ", NODE_ENV: "test" }))).toBeUndefined();
  });
});

describe("sandboxEndpoint", () => {
  it("is one endpoint with one host-key store for every SSH user", () => {
    resetSandboxHostKeysForTests();
    const env = appEnv({
      SANDBOX_HOST: "vm",
      SANDBOX_PORT: "2222",
      SANDBOX_USER: '"ops"',
      NODE_ENV: "test",
    });
    const first = sandboxEndpoint(env);
    const second = sandboxEndpoint(env);
    expect(first).toMatchObject({ host: "vm", port: 2222, user: "ops" });
    expect(first?.hostKeys).toBe(second?.hostKeys);
    expect(sandboxEndpoint(appEnv({ NODE_ENV: "development" }))).toBeUndefined();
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

describe("sandboxPrivateKey", () => {
  const PEM =
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaA==\n-----END OPENSSH PRIVATE KEY-----\n";

  it("uses a key the app made when none is set, which Tailscale SSH also accepts", () => {
    const made = sandboxPrivateKey(appEnv({ SANDBOX_HOST: "vm" }));
    expect(made).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----/);
    expect(sandboxEndpoint(appEnv({ SANDBOX_HOST: "vm" }))?.privateKey).toBe(made);
    db.delete(kv).where(eq(kv.key, "OPTION:sandboxSshKey")).run();
  });

  it("takes an inline key, with \\n escapes from a one-line env file", () => {
    const oneLine = PEM.trim().replaceAll("\n", "\\n");
    expect(sandboxPrivateKey(appEnv({ SANDBOX_SSH_KEY: `"${oneLine}"` }))).toBe(PEM);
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
      expect(sandboxEndpoint(env)).toMatchObject({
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
      expect(sandboxPrivateKey(env)).toBeUndefined();
      expect(sandboxPrivateKey(env)).toBeUndefined();
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0]![0])).toContain("pnpm sandbox:up");
    } finally {
      error.mockRestore();
    }
  });
});

describe("writeSandboxPublicKey", () => {
  it("writes the app's public key where a sandbox container reads it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sandbox-pub-"));
    try {
      const file = join(dir, "keys", "authorized_keys");
      writeSandboxPublicKey(appEnv({ SANDBOX_PUBLIC_KEY_FILE: file }));
      const written = readFileSync(file, "utf8");
      expect(written).toMatch(/^ssh-ed25519 \S+ tiny-agents\n$/);
      expect(written.trim()).toBe(sandboxPublicKey(appEnv({})));
    } finally {
      rmSync(dir, { recursive: true, force: true });
      db.delete(kv).where(eq(kv.key, "OPTION:sandboxSshKey")).run();
    }
  });
});

describe("the sandbox on Instabox, chosen in Settings", () => {
  const settings = (values: Partial<Record<OptionKey, string>>) => {
    for (const [key, value] of Object.entries(values)) saveOption(key as OptionKey, value);
  };
  afterEach(() => {
    for (const key of INSTABOX_OPTIONS) saveOption(key, "");
  });

  it("counts as a configured sandbox with no host and no app SSH key", () => {
    settings({ sandboxProvider: "instabox", sandboxInstaboxApiKey: "ibk_test" });
    const env = appEnv({ NODE_ENV: "production" });
    expect(sandboxConfigured(env)).toBe(true);
    expect(sandboxHost(env)).toBeUndefined();
    expect(sandboxPublicKey(env)).toBeNull();
  });

  it("names the machine tiny-agents unless told otherwise", () => {
    settings({ sandboxProvider: "instabox", sandboxInstaboxApiKey: "ibk_test" });
    expect(instaboxSettings(appEnv())).toEqual({
      apiKey: "ibk_test",
      name: "tiny-agents",
      templateId: undefined,
    });
    settings({ sandboxInstaboxMachine: "bots", sandboxInstaboxTemplate: "universal" });
    expect(instaboxSettings(appEnv())).toEqual({
      apiKey: "ibk_test",
      name: "bots",
      templateId: "universal",
    });
  });

  it("keeps the API key sealed, so the settings list never shows it", () => {
    settings({ sandboxInstaboxApiKey: "ibk_secret_value" });
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:sandboxInstaboxApiKey")).get();
    expect(row?.value).not.toContain("ibk_secret_value");
    expect(listOptions().find((o) => o.key === "sandboxInstaboxApiKey")).toEqual({
      key: "sandboxInstaboxApiKey",
      secret: true,
      value: null,
      set: true,
      env: null,
    });
  });

  it("refuses a provider, key or machine name Instabox would not take", () => {
    expect(() => saveOption("sandboxProvider", "microvm")).toThrow(
      '"microvm" is not a place the sandbox runs here: ssh or instabox.',
    );
    expect(() => saveOption("sandboxInstaboxApiKey", "sk-live-123")).toThrow(
      "This is not an Instabox API key, which starts ibk_.",
    );
    expect(() => saveOption("sandboxInstaboxMachine", "My Box")).toThrow(
      '"My Box" is not a machine name: lowercase letters, digits and -, starting with a letter or digit.',
    );
  });

  it("names the missing key on first use, instead of failing to start", async () => {
    settings({ sandboxProvider: "instabox" });
    const connection = sandboxConnection(appEnv());
    expect(connection).toBeDefined();
    await expect(connection!.exec("true")).rejects.toThrow(
      "The sandbox runs on Instabox but has no API key. Add it in Settings → Features → Sandbox.",
    );
    connection!.close();
  });
});
