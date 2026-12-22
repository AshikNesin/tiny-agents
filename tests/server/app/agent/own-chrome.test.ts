import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { nodeRequestListener } from "../../../../apps/web/src/server/node-listener";
import { attachPlugins } from "../../../../apps/web/src/server/plugins";
import { getBrowserSessions } from "../../../../apps/web/src/server/api/bots/browser.sessions";
import { authToken, fakeCatalog, fakeModel, useTestRuntime } from "../../fixtures";
import { api, createTestApp } from "../../helpers";

const EXTENSION = resolve("packages/chrome-extension/extension");
const chromiumPath = [chromium.executablePath(), "/usr/bin/chromium"].find(
  (path) => path && existsSync(path),
);

describe.skipIf(!chromiumPath)("My Chrome, from pairing to Stop", () => {
  const cleanups: (() => Promise<unknown> | void)[] = [];
  afterAll(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    vi.unstubAllEnvs();
  });

  const app = createTestApp();
  let token: string;
  let server: string;
  let person: BrowserContext;
  let panel: Page;
  let target: { profile: string; tab: string };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (method: string, path: string, json?: unknown): Promise<any> => {
    const answer = await api(app, `/api/v1${path}`, { method, token, ...(json ? { json } : {}) });
    expect(answer.status, `${method} ${path}`).toBeLessThan(300);
    return answer.body.data;
  };

  beforeAll(async () => {
    vi.stubEnv("BROWSER_ALLOWED_PRIVATE_HOSTS", "127.0.0.1");
    token = await authToken("my-chrome@example.com");
    useTestRuntime({
      createConversation: vi.fn(async () => 4321),
      configure: vi.fn(async () => undefined),
      onActivity: vi.fn(() => () => undefined),
      isBusy: vi.fn(() => false),
      busyConversations: vi.fn(() => []),
      listCapabilities: vi.fn(() => []),
      catalog: fakeCatalog([fakeModel("m", { name: "M" })]),
    } as never);
    const listener = nodeRequestListener(app.fetch);
    const home = createServer((req, res) => {
      if (req.url !== "/shop") return void listener(req, res);
      res.setHeader("content-type", "text/html");
      res.end("<h1>The shop</h1>");
    });
    const sockets = attachPlugins(home);
    await new Promise<void>((done) => home.listen(0, "127.0.0.1", done));
    cleanups.push(() => {
      sockets.close();
      home.closeAllConnections();
      home.close();
    });
    server = `http://127.0.0.1:${(home.address() as AddressInfo).port}`;
    const { id } = await call("POST", "/bots", {
      name: "Scout",
      modelId: "m",
      systemPrompt: "",
      browserPlace: "own-chrome",
    });
    target = { profile: `at-own-chrome--${id}`, tab: id };

    const profile = mkdtempSync(join(tmpdir(), "my-chrome-"));
    cleanups.push(() =>
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
    );
    person = await chromium.launchPersistentContext(profile, {
      executablePath: chromiumPath!,
      args: [
        "--no-sandbox",
        "--headless=new",
        "--proxy-server=direct://",
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
      ],
      ignoreDefaultArgs: ["--disable-extensions"],
    });
    cleanups.push(() => person.close());
    cleanups.push(() => getBrowserSessions().closeAll());
    const worker = person.serviceWorkers()[0] ?? (await person.waitForEvent("serviceworker"));
    panel = person.pages()[0]!;
    await panel.goto(`chrome-extension://${new URL(worker.url()).host}/panel.html`);
  }, 60_000);

  beforeEach(async () => {
    await panel.getByText(/^(Not connected|Connected)$/).waitFor();
    if ((await panel.getByRole("status").first().textContent()) === "Connected") return;
    const { code } = await call("POST", "/own-chrome/pairing");
    await panel.getByLabel("Pairing link").fill(`${server}/settings/own-chrome#pair=${code}`);
    await panel.getByRole("button", { name: "Connect" }).click();
    await panel.getByText("Connected", { exact: true }).waitFor();
  });

  it("opens the bot's page there, and shows the bot at work in the panel", async () => {
    const { session } = await getBrowserSessions().acquire(target);
    expect((await session.navigate(`${server}/shop`)).status).toBe(200);
    expect(await session.snapshot()).toContain("The shop");
    await panel.getByText("Scout", { exact: true }).waitFor();
    expect(person.pages().map((page) => page.url())).toContain(`${server}/shop`);
    expect(await call("GET", `/bots/${target.tab}/browser`)).toMatchObject({
      active: true,
      mode: "headless",
      place: { label: "My Chrome" },
    });
  });

  it("asks the owner in the panel, and goes on when they hand it back", async () => {
    await getBrowserSessions().acquire(target);
    const handed = getBrowserSessions().requestTakeover(target, "Sign in to the shop", 20_000);
    await panel.getByText("Asks you: Sign in to the shop").waitFor();
    await panel.getByRole("button", { name: "Hand back" }).click();
    expect(await handed).toBe("released");
    await expect.poll(() => panel.getByText("Asks you:").count()).toBe(0);
  });

  it("stops every bot, and says so to the next one that asks", async () => {
    const { session } = await getBrowserSessions().acquire(target);
    await session.navigate(`${server}/shop`);
    await panel.getByRole("button", { name: "Stop all bots" }).click();
    await panel.getByText("Off", { exact: true }).waitFor();
    await expect
      .poll(() => person.pages().map((page) => page.url()))
      .not.toContain(`${server}/shop`);
    await expect
      .poll(() =>
        getBrowserSessions()
          .acquire(target)
          .then(String, (error: Error) => error.message),
      )
      .toContain("The owner's Chrome is not connected.");
    await panel.getByLabel("Let bots use this Chrome").check();
    await panel.getByText("Connected", { exact: true }).waitFor();
    const { session: again } = await getBrowserSessions().acquire(target);
    expect((await again.navigate(`${server}/shop`)).status).toBe(200);
  });

  it("forgets the server once the owner removes this Chrome in Settings", async () => {
    const [{ id }] = await call("GET", "/own-chrome");
    await call("DELETE", `/own-chrome/${id}`);
    await panel.getByLabel("Pairing link").waitFor();
    expect(await panel.getByRole("alert").textContent()).toContain("not paired any more");
  });
});
