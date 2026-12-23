import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { WebSocket } from "ws";
import { attachPlugins } from "../../../apps/web/src/server/plugins";
import { bots, chromeLogins, db, ownChromes } from "../../../apps/web/src/server/db";
import { resealLogins } from "../../../apps/web/src/core-plugins/own-chrome/server/logins";
import { getBrowserSessions } from "../../../apps/web/src/server/api/live/browser.sessions";
import { authToken, fakeCatalog, fakeModel, useTestRuntime } from "../fixtures";
import { api, createTestApp } from "../helpers";

const token = await authToken("own-chrome@example.com");
const app = createTestApp();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = any;
const call = (method: string, path: string, json?: unknown) =>
  api<Data>(app, `/api/v1${path}`, { method, token, ...(json ? { json } : {}) });
const anyone = (path: string, json: unknown) =>
  api<Data>(app, `/api/v1${path}`, { method: "POST", json });

async function pair(name = "Chrome on macOS"): Promise<string> {
  const { code } = (await call("POST", "/own-chrome/pairing")).body.data;
  const paired = await anyone("/own-chrome/pair", { code, name });
  expect(paired.status).toBe(200);
  return paired.body.data.key;
}

describe("pairing the owner's Chrome", () => {
  let server: Server;
  let origin: string;
  let attached: ReturnType<typeof attachPlugins>;

  beforeEach(async () => {
    server = createServer();
    attached = attachPlugins(server);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    vi.useRealTimers();
    attached.close();
    server.close();
    await db.delete(ownChromes);
  });

  async function connect(ticket: string): Promise<WebSocket> {
    const socket = new WebSocket(`${origin}/api/v1/own-chrome/socket?ticket=${ticket}`, {
      origin: "chrome-extension://abcdefgh",
    });
    await new Promise<void>((done, fail) => {
      socket.once("open", done);
      socket.once("error", fail);
    });
    return socket;
  }

  it("trades a link once for a key that is stored only as a hash", async () => {
    const { code } = (await call("POST", "/own-chrome/pairing")).body.data;
    const first = await anyone("/own-chrome/pair", { code, name: "Chrome on macOS" });
    expect(first.status).toBe(200);
    const again = await anyone("/own-chrome/pair", { code, name: "Thief" });
    expect(again.status).toBe(401);
    expect(again.body.error?.message).toContain("was used or has expired");
    const rows = await db.select().from(ownChromes);
    expect(rows.map((row) => row.name)).toEqual(["Chrome on macOS"]);
    expect(JSON.stringify(rows)).not.toContain(first.body.data.key);
  });

  it("refuses a link after five minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { code } = (await call("POST", "/own-chrome/pairing")).body.data;
    vi.setSystemTime(Date.now() + 5 * 60_000);
    expect((await anyone("/own-chrome/pair", { code, name: "Late" })).status).toBe(401);
  });

  it("needs the owner to make a link, list Chromes or remove one", async () => {
    for (const [method, path] of [
      ["POST", "/own-chrome/pairing"],
      ["GET", "/own-chrome"],
      ["DELETE", "/own-chrome/1"],
      ["GET", "/own-chrome/extension.zip"],
    ] as const) {
      expect((await api(app, `/api/v1${path}`, { method })).status, path).toBe(401);
    }
  });

  it("does not let the key into the rest of the app", async () => {
    const key = await pair();
    const answer = await api(app, "/api/v1/bots", { token: key });
    expect(answer.status).toBe(401);
  });

  it("opens the socket with a ticket once, and shows the Chrome as connected", async () => {
    const key = await pair();
    const { ticket } = (await anyone("/own-chrome/ticket", { key })).body.data;
    const socket = await connect(ticket);
    await expect(connect(ticket)).rejects.toThrow("401");
    expect((await call("GET", "/own-chrome")).body.data).toMatchObject([
      { name: "Chrome on macOS", connected: true },
    ]);
    socket.close();
    await expect
      .poll(async () => (await call("GET", "/own-chrome")).body.data[0].connected)
      .toBe(false);
  });

  it("cuts a removed Chrome off at once and refuses its key", async () => {
    const key = await pair();
    const socket = await connect((await anyone("/own-chrome/ticket", { key })).body.data.ticket);
    const closed = new Promise<void>((done) => socket.once("close", () => done()));
    const [{ id }] = (await call("GET", "/own-chrome")).body.data;
    expect((await call("DELETE", `/own-chrome/${id}`)).status).toBe(200);
    await closed;
    expect((await anyone("/own-chrome/ticket", { key })).status).toBe(401);
    expect((await call("GET", "/own-chrome")).body.data).toEqual([]);
  });

  it("serves the extension as a folder to load unpacked", async () => {
    const response = await app.request("/api/v1/own-chrome/extension.zip", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const manifest = files["tiny-agents-chrome/manifest.json"]!;
    expect(JSON.parse(Buffer.from(manifest).toString())).toMatchObject({ manifest_version: 3 });
    expect(Object.keys(files)).toContain("tiny-agents-chrome/panel.html");
  });
});

describe("a bot that browses in the owner's Chrome", () => {
  beforeEach(() => {
    useTestRuntime({
      createConversation: vi.fn(async () => Math.floor(Math.random() * 100000) + 1000),
      configure: vi.fn(async () => undefined),
      onActivity: vi.fn(() => () => undefined),
      isBusy: vi.fn(() => false),
      busyConversations: vi.fn(() => []),
      listCapabilities: vi.fn(() => []),
      catalog: fakeCatalog([fakeModel("m", { name: "M" })]),
    } as never);
  });
  afterEach(async () => {
    await db.delete(bots);
  });
  const create = (json: object) =>
    call("POST", "/bots", { name: "Scout", modelId: "m", systemPrompt: "", ...json });

  it("offers My Chrome to a bot, and never as the whole server's browser", async () => {
    const { data } = (await call("GET", "/features")).body;
    expect(data.botBrowserPlaces.map((place: Data) => place.id)).toEqual(["own-chrome"]);
    expect(data.browserPlaces.map((place: Data) => place.id)).not.toContain("own-chrome");
  });

  it("keeps the choice, and gives it back up", async () => {
    const made = await create({ browserPlace: "own-chrome" });
    expect(made.status).toBe(201);
    const { id } = made.body.data;
    expect((await call("GET", `/bots/${id}`)).body.data.browserPlace).toBe("own-chrome");
    await call("PATCH", `/bots/${id}`, { browserPlace: null });
    expect((await call("GET", `/bots/${id}`)).body.data.browserPlace).toBeNull();
  });

  it("refuses a browser no plugin offers", async () => {
    const made = await create({ browserPlace: "nowhere" });
    expect(made.status).toBe(400);
    expect(made.body.error?.message).toBe('No plugin offers a bot the browser "nowhere".');
  });

  it("is never shared, whichever of the two comes first", async () => {
    const guest = await call("POST", "/people", {
      name: "Grace",
      email: "grace@example.com",
      password: "correct horse battery",
    });
    expect(guest.status).toBe(201);
    const guestIds = [guest.body.data.id];
    const shared = (await create({ guestIds })).body.data;
    const placed = await call("PATCH", `/bots/${shared.id}`, { browserPlace: "own-chrome" });
    expect(placed.status).toBe(400);
    expect(placed.body.error?.message).toContain("A shared bot can't use My Chrome");
    const own = (await create({ name: "Rover", browserPlace: "own-chrome" })).body.data;
    expect((await call("PATCH", `/bots/${own.id}`, { guestIds })).status).toBe(400);
    expect((await call("GET", `/bots/${own.id}`)).body.data.guestIds).toEqual([]);
  });

  it("is told that Chrome is not connected, and gets no other browser instead", async () => {
    const { id } = (await create({ browserPlace: "own-chrome" })).body.data;
    await expect(
      getBrowserSessions().acquire({ profile: `at-own-chrome--${id}`, tab: id }),
    ).rejects.toThrow("The owner's Chrome is not connected.");
    const status = (await call("GET", `/bots/${id}/browser`)).body.data;
    expect(status).toMatchObject({ active: false, place: { label: "My Chrome" } });
  });
});

describe("copying a login", () => {
  afterEach(async () => {
    vi.unstubAllEnvs();
    await db.delete(chromeLogins);
    await db.delete(ownChromes);
  });

  const login = (key: string, more: object = {}) => ({
    key,
    site: "example.com",
    starts: true,
    cookies: [
      {
        name: "sid",
        value: "s3cret-session",
        domain: ".example.com",
        path: "/",
        httpOnly: true,
        secure: true,
      },
    ],
    storage: [{ origin: "https://app.example.com", items: { token: "s3cret-token" } }],
    ...more,
  });
  const copy = (key: string, more?: object) => anyone("/own-chrome/copy-login", login(key, more));

  it("stores it sealed, and lists only the site and when it was copied", async () => {
    expect((await copy(await pair())).status).toBe(200);
    expect(JSON.stringify(await db.select().from(chromeLogins))).not.toContain("s3cret");
    expect((await call("GET", "/own-chrome/logins")).body.data).toEqual([
      { site: "example.com", copiedAt: expect.any(String) },
    ]);
  });

  it("refuses a Chrome that is not paired, and what belongs to another site", async () => {
    expect((await copy("wrong")).status).toBe(401);
    const key = await pair();
    const other = login(key).cookies.map((cookie) => ({ ...cookie, domain: ".notexample.com" }));
    expect((await copy(key, { cookies: other })).status).toBe(400);
    const storage = [{ origin: "https://example.com.evil.test", items: {} }];
    expect((await copy(key, { storage })).status).toBe(400);
    expect((await copy(key, { site: "com" })).status).toBe(400);
    expect(await db.select().from(chromeLogins)).toEqual([]);
  });

  it("takes changes only from the Chrome that copied it, until it is removed", async () => {
    const [mine, theirs] = [await pair(), await pair("Other")];
    await copy(mine);
    expect((await copy(theirs, { starts: false })).status).toBe(404);
    await anyone("/own-chrome/forget-login", { key: theirs, site: "example.com" });
    expect((await copy(mine, { starts: false })).status).toBe(200);
    expect((await call("DELETE", "/own-chrome/logins/example.com")).status).toBe(200);
    expect((await copy(mine, { starts: false })).status).toBe(404);
  });

  it("removes the logins a Chrome copied when that Chrome is removed", async () => {
    await copy(await pair());
    const [{ id }] = (await call("GET", "/own-chrome")).body.data;
    await call("DELETE", `/own-chrome/${id}`);
    expect((await call("GET", "/own-chrome/logins")).body.data).toEqual([]);
    expect((await db.select().from(chromeLogins)).map((row) => row.sealed)).toEqual([null]);
  });

  it("keeps a copy readable when SECRETS_KEY changes", async () => {
    const key = await pair();
    await copy(key);
    vi.stubEnv("SECRETS_KEY_PREVIOUS", process.env.SECRETS_KEY!);
    vi.stubEnv("SECRETS_KEY", "bmV3LXRlc3Qta2V5LW5vdC1mb3ItcHJvZHVjdGlvbi1hdC1hbGw");
    expect(await resealLogins()).toBe(1);
    expect(await resealLogins()).toBe(0);
    vi.stubEnv("SECRETS_KEY_PREVIOUS", "");
    expect((await copy(key, { starts: false })).status).toBe(200);
  });
});
