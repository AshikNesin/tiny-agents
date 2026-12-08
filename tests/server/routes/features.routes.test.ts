import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { like } from "drizzle-orm";
import { users } from "@groot/core/database/schema";
import { db, kv } from "../../../apps/web/src/server/db";
import { appEnv } from "../../../apps/web/src/server/env";
import {
  features,
  seedFeatures,
  setFeature,
} from "../../../apps/web/src/server/api/options/features";
import {
  sandboxConnection,
  sandboxHostKeys,
} from "../../../apps/web/src/server/api/sandbox/sandbox-host";
import { vmEndpoint, vmHost } from "../../../apps/web/src/server/api/vm-sandbox/vm-sandbox.place";
import {
  generateSshKey,
  generateSshKeyPair,
  sshPublicKey,
} from "../../../packages/sandbox-sdk/src/ssh/keys";
import { getTerminalService } from "../../../apps/web/src/server/api/terminal/terminal.instance";
import { browserLiveViewHint } from "../../../apps/web/src/server/api/bots/browser.sessions";
import {
  FEATURE_NAMES,
  type FeaturesData,
  type SandboxKeyData,
} from "../../../apps/web/src/shared/api/options";
import { api, createTestApp } from "../helpers";
import { authToken } from "../fixtures";

const app = createTestApp();
let token: string;

beforeAll(async () => {
  token = await authToken("features-test@example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
  db.delete(kv).where(like(kv.key, "OPTION:%")).run();
  db.delete(kv).where(like(kv.key, "FEATURE:%")).run();
  for (const name of FEATURE_NAMES) setFeature(name, true);
});

const turn = (name: string, on: boolean) =>
  api<FeaturesData>(app, `/api/v1/features/${name}`, { method: "PUT", token, json: { on } });

describe("feature switches", () => {
  it("turn the sandbox off even with a host saved", async () => {
    vi.stubEnv("SANDBOX_HOST", "vm.example");
    expect(sandboxConnection()).toBeDefined();
    const res = await turn("sandbox", false);
    expect(res.status).toBe(200);
    expect(res.body.data?.features).toMatchObject({ sandbox: false, computer: false });
    expect(sandboxConnection()).toBeUndefined();
  });

  it("give the terminal the sandbox once it is turned on, with no restart", async () => {
    vi.stubEnv("SANDBOX_HOST", "vm.example");
    await turn("sandbox", false);
    const before = getTerminalService();
    await turn("sandbox", true);
    expect(getTerminalService()).not.toBe(before);
  });

  it("refuse Computer while the sandbox is off", async () => {
    await turn("sandbox", false);
    await turn("computer", false);
    expect((await turn("computer", true)).status).toBe(409);
  });

  it("say where to turn the browser on when it is off", async () => {
    await turn("browser", false);
    expect(browserLiveViewHint()).toBe("Turn on Browser in Settings → Features.");
  });

  it("refuse a voice input ticket while Voice input is off", async () => {
    await turn("voice", false);
    const res = await api(app, "/api/v1/dictation/ticket", { method: "POST", token });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain("Settings → Features");
  });

  it("answer the Reviews list with 409, not a server error, while the sandbox is off", async () => {
    await turn("sandbox", false);
    const res = await api(app, "/api/v1/code/reviews/inbox", { token });
    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain(
      "Turn on Sandbox and set its host in Settings → Features",
    );
  });

  it("answer 404 for a name that is not a feature", async () => {
    expect((await turn("nope", true)).status).toBe(404);
  });
});

describe("seedFeatures", () => {
  const reseed = () => {
    db.delete(kv).where(like(kv.key, "FEATURE:%")).run();
    seedFeatures(appEnv());
  };

  it("keeps an existing production server's sandbox, browser and voice on", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SANDBOX_HOST", "");
    vi.stubEnv("TINYFISH_API_KEY", "");
    reseed();
    expect(features()).toEqual({
      sandbox: true,
      browser: true,
      computer: true,
      webSearch: false,
      voice: true,
    });
    expect(vmHost()).toBe("tiny-agents-vm");
  });

  it("leaves every feature off on a new install, and runs once", () => {
    const people = db.select().from(users).all();
    db.delete(users).run();
    reseed();
    db.insert(users).values(people).run();
    expect(Object.values(features())).toEqual([false, false, false, false, false]);
    seedFeatures(appEnv());
    expect(features().browser).toBe(false);
  });
});

describe("sandbox SSH key", () => {
  const key = () => api<SandboxKeyData>(app, "/api/v1/features/sandbox/key", { token });

  it("makes one key pair, keeps it, and gives the SSH endpoint its private half", async () => {
    const first = await key();
    expect(first.status).toBe(200);
    const publicKey = first.body.data?.publicKey;
    expect(publicKey).toMatch(/^ssh-ed25519 [A-Za-z0-9+/=]+ tiny-agents$/);
    expect((await key()).body.data?.publicKey).toBe(publicKey);
    vi.stubEnv("SANDBOX_HOST", "vm.example");
    expect(sshPublicKey(vmEndpoint(appEnv(), sandboxHostKeys())?.privateKey ?? "")).toBe(publicKey);
  });

  it("shows the public half of a key set in SANDBOX_SSH_KEY instead", async () => {
    const own = generateSshKey();
    vi.stubEnv("SANDBOX_SSH_KEY", own.replaceAll("\n", "\\n"));
    expect((await key()).body.data?.publicKey).toBe(sshPublicKey(own));
  });

  it("keeps a saved key it can't read instead of replacing it", async () => {
    await key();
    const saved = db.select().from(kv).where(like(kv.key, "OPTION:sandboxSshKey")).get();
    vi.stubEnv("SECRETS_KEY", "b3RoZXIta2V5LW9mLWF0LWxlYXN0LXRoaXJ0eS10d28tYnl0ZXM");
    expect((await key()).body.data?.publicKey).toBeNull();
    expect(db.select().from(kv).where(like(kv.key, "OPTION:sandboxSshKey")).get()).toEqual(saved);
  });

  it("makes no key while SECRETS_KEY is too short to seal it, and none for MicroVM", async () => {
    vi.stubEnv("SECRETS_KEY", "short");
    expect((await key()).body.data?.publicKey).toBeNull();
    vi.stubEnv("SECRETS_KEY", undefined);
    vi.stubEnv("SANDBOX_PROVIDER", "microvm");
    expect((await key()).body.data?.publicKey).toBeNull();
  });

  it("only makes keys it can read back, though ssh2 writes about one ed25519 key in 256 malformed", () => {
    const unreadable = Array.from({ length: 1500 }, () =>
      generateSshKeyPair("tiny-agents-microvm"),
    ).filter(
      ({ privateKey, publicKey }) =>
        !publicKey.startsWith("ssh-ed25519 ") ||
        sshPublicKey(privateKey, "tiny-agents-microvm") !== publicKey,
    );
    expect(unreadable).toEqual([]);
  });

  it("refuses a public key pasted as the private key", () => {
    expect(sshPublicKey(sshPublicKey(generateSshKey()) ?? "")).toBeUndefined();
  });
});
