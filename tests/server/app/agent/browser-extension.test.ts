import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type BrowserContext, type Worker } from "playwright-core";
import { WebSocketServer } from "ws";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  connectExtension,
  type ExtensionChrome,
} from "../../../../packages/browser-sdk/src/extension/index";
import type { BrowserSession } from "../../../../packages/browser-sdk/src/session";
import { has } from "../../../capabilities";
import { refusal } from "../../../../packages/chrome-extension/extension/cdp-rules.js";

const EXTENSION = resolve("packages/chrome-extension/extension");
const chromiumPath = [chromium.executablePath(), "/usr/bin/chromium"].find(
  (path) => path && existsSync(path),
);
const OPEN = { viewportWidth: 1000, viewportHeight: 700, allowedPrivateHosts: "127.0.0.1" };

const cleanups: (() => Promise<unknown> | void)[] = [];
afterAll(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function listen(
  host: string,
  answer: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<number> {
  const server = createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    answer(req, res);
  });
  await new Promise<void>((done) => server.listen(0, host, done));
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return (server.address() as AddressInfo).port;
}

const realChrome = Boolean(chromiumPath) && has("second-loopback");

describe.skipIf(!realChrome)("a person's own Chrome, through the extension", () => {
  let site: string;
  let person: BrowserContext;
  let worker: Worker;
  let connection: Promise<ExtensionChrome>;
  let chrome: ExtensionChrome;
  let bot: BrowserSession;

  const setStorage = (values: Record<string, unknown>) =>
    worker.evaluate((stored) => {
      const api = (globalThis as unknown as { chrome: { storage: { local: { set: Set } } } })
        .chrome;
      type Set = (values: unknown) => Promise<void>;
      return api.storage.local.set(stored);
    }, values);

  beforeAll(async () => {
    const secret = await listen("127.0.0.2", (_req, res) => res.end("router admin"));
    const port = await listen("127.0.0.1", (req, res) => {
      if (req.url === "/login") {
        res.setHeader("set-cookie", "sid=ada; HttpOnly; Path=/; Max-Age=9999");
        return res.end("<p>Signed in</p>");
      }
      if (req.url === "/inside") {
        res.writeHead(302, { location: `http://127.0.0.2:${secret}/` });
        return res.end();
      }
      if (req.url === "/popup") return res.end("<h1>Popup page</h1>");
      const who = req.headers.cookie?.includes("sid=ada") ? "Hello Ada" : "Please sign in";
      return res.end(
        `<title>Home</title><h1>${who}</h1><label>Name <input></label>` +
          `<button onclick="document.querySelector('p').textContent = document.querySelector('input').value + ' ' + event.isTrusted">Save</button>` +
          `<p></p><a href="/popup" target="_blank">Details</a>` +
          `<a href="http://127.0.0.2:${secret}/" target="_blank">Router</a>` +
          `<a href="http://localhost:${req.socket.localPort}/popup" target="_blank">Bank</a>`,
      );
    });
    site = `http://127.0.0.1:${port}`;

    const sockets = new WebSocketServer({ noServer: true });
    const home = createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: { ticket: "one" } }));
    });
    home.on("upgrade", (req, socket, head) =>
      sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws)),
    );
    await new Promise<void>((done) => home.listen(0, "127.0.0.1", done));
    cleanups.push(() => {
      home.closeAllConnections();
      home.close();
    });
    cleanups.push(() => {
      for (const socket of sockets.clients) socket.terminate();
      return new Promise((done) => sockets.close(done));
    });
    const nextConnection = () =>
      new Promise<ExtensionChrome>((done) => {
        sockets.once("connection", (socket) => {
          const connected = connectExtension({
            send: (text) => socket.send(text),
            onMessage: (listener) => socket.on("message", (data) => listener(String(data))),
            onClose: (listener) => socket.on("close", listener),
            close: () => socket.close(),
          });
          connected.onClose(() => {
            connection = nextConnection();
          });
          done(connected);
        });
      });
    connection = nextConnection();

    const profile = mkdtempSync(join(tmpdir(), "own-chrome-"));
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
    const page = person.pages()[0]!;
    await page.goto(`${site}/login`);
    worker = person.serviceWorkers()[0] ?? (await person.waitForEvent("serviceworker"));
    const server = `http://127.0.0.1:${(home.address() as AddressInfo).port}`;
    await setStorage({ server, key: "paired", on: true });
    await connection;
  }, 60_000);

  beforeEach(async () => {
    chrome = await connection;
    bot = await chrome.open({ id: "bot-1", label: "Scout" }, OPEN);
  });
  afterEach(() => bot.close());

  it("reads a page with the person's login, and types and clicks as a person would", async () => {
    const page = await bot.navigate(`${site}/`);
    expect(page.status).toBe(200);
    expect(await bot.snapshot()).toContain("Hello Ada");
    await bot.locate!({ label: "Name" }, { do: "fill", value: "Grace" });
    await bot.locate!({ role: "button", name: "Save" }, { do: "click" });
    expect(await bot.text!()).toContain("Grace true");
  });

  it("takes two screenshots in a row", async () => {
    await bot.navigate(`${site}/`);
    const shots = [await bot.screenshot(), await bot.screenshot()];
    for (const shot of shots) {
      expect(Buffer.from(shot.data, "base64").subarray(0, 3).toString("hex")).toBe("ffd8ff");
    }
  });

  it("shows the bot only its own tab, in a group with its name, and leaves the person's tab", async () => {
    await bot.navigate(`${site}/`);
    expect(await bot.tabs!()).toEqual([{ url: `${site}/`, title: "Home", current: true }]);
    expect(person.pages()[0]!.url()).toBe(`${site}/login`);
    const groups = await worker.evaluate(() => {
      const api = (globalThis as unknown as { chrome: { tabGroups: { query: Query } } }).chrome;
      type Query = (filter: object) => Promise<{ title: string }[]>;
      return api.tabGroups.query({});
    });
    expect(groups.map((group) => group.title)).toEqual(["Scout"]);
  });

  it("refuses a redirect to a private address", async () => {
    await expect(bot.navigate(`${site}/inside`)).rejects.toThrow("private address (127.0.0.2");
  });

  it("follows a link that opens a new tab", async () => {
    await bot.navigate(`${site}/`);
    const click = await bot.locate!({ role: "link", name: "Details" }, { do: "click" });
    expect(click).toMatchObject({ url: `${site}/popup`, newTab: true });
    expect(await bot.snapshot()).toContain("Popup page");
  });

  it("refuses a link whose new tab is at a private address", async () => {
    await bot.navigate(`${site}/`);
    const click = bot.locate!({ role: "link", name: "Router" }, { do: "click" });
    await expect(click).rejects.toThrow("private address (127.0.0.2");
    expect((await bot.tabs!()).map((tab) => tab.url)).toEqual([`${site}/`]);
  });

  it("closes a new tab that a link opens on a blocked site", async () => {
    await setStorage({ blockedSites: ["localhost"] });
    await bot.navigate(`${site}/`);
    const click = await bot.locate!({ role: "link", name: "Bank" }, { do: "click" });
    expect(click).toEqual({ url: `${site}/` });
    await expect
      .poll(() => person.pages().filter((page) => page.url().includes("localhost")).length)
      .toBe(0);
    await setStorage({ blockedSites: [] });
  });

  it.each([
    ["Network.getAllCookies", {}],
    ["Network.setCookie", { name: "sid", value: "x", url: "https://example.com" }],
    ["Storage.getCookies", {}],
    ["DOM.setFileInputFiles", { files: ["/etc/passwd"], nodeId: 1 }],
    ["Fetch.disable", {}],
  ])("refuses %s, which reaches past the bot's own pages", async (method, params) => {
    await expect(bot.cdp!(method, params)).rejects.toThrow("owner's own Chrome");
  });

  it("keeps bots out of a blocked site, by address and by redirect, but not the person", async () => {
    const local = site.replace("127.0.0.1", "localhost");
    const other = await chrome.open(
      { id: "bot-2", label: "Rook" },
      { ...OPEN, allowedPrivateHosts: "127.0.0.1,localhost" },
    );
    await other.navigate(`${local}/`);
    expect(await other.snapshot()).toContain("Please sign in");
    await setStorage({ blockedSites: ["localhost"] });
    await expect
      .poll(() => other.navigate(`${local}/`).then(String, (error: Error) => error.message))
      .toContain("The owner does not let bots open localhost");
    await other.navigate(`${site}/`);
    const reached = await other.cdp!("Runtime.evaluate", {
      expression: `fetch("${local}/", { mode: "no-cors" }).then(() => "reached", () => "blocked")`,
      awaitPromise: true,
    });
    expect(reached).toMatchObject({ result: { value: "blocked" } });
    const page = await person.newPage();
    await page.goto(`${local}/`);
    expect(await page.textContent("h1")).toBe("Please sign in");
    await page.close();
    await setStorage({ blockedSites: [] });
    await other.close();
  });

  it("closes the bot's tabs and reports the end when the bot is done", async () => {
    const done = await chrome.open({ id: "bot-3", label: "Pawn" }, OPEN);
    await done.navigate(`${site}/popup?mine`);
    const open = () => person.pages().filter((page) => page.url().endsWith("?mine")).length;
    await expect.poll(open).toBe(1);
    await done.close();
    await expect.poll(open).toBe(0);
  });

  it("tells the bot that Chrome went away, and serves it again once Chrome is back", async () => {
    await bot.navigate(`${site}/`);
    const ended = new Promise<void>((done) => bot.onDisconnect!(done));
    chrome.close();
    await ended;
    await expect(chrome.open({ id: "bot-1", label: "Scout" }, OPEN)).rejects.toThrow(
      "not connected any more",
    );
    bot = await (await connection).open({ id: "bot-1", label: "Scout" }, OPEN);
    expect((await bot.navigate(`${site}/`)).status).toBe(200);
  });
});

describe("what a bot may send to the person's Chrome", () => {
  it.each([
    ["Page.navigate", { url: "https://example.com/" }, undefined],
    ["Page.navigate", { url: "about:blank" }, undefined],
    ["Page.navigate", { url: "file:///etc/passwd" }, "Only http and https pages open"],
    ["Page.navigate", { url: "chrome://settings" }, "Only http and https pages open"],
    ["Page.navigate", { url: "https://my.bank.example/pay" }, "does not let bots open my.bank"],
    ["Page.navigate", { url: "https://notbank.example/" }, undefined],
    ["Input.dispatchMouseEvent", {}, undefined],
    ["Browser.close", {}, "Browser.close is not allowed"],
    ["Extensions.loadUnpacked", {}, "Extensions.loadUnpacked is not allowed"],
    ["Security.setIgnoreCertificateErrors", { ignore: true }, "is not allowed"],
  ])("%s %j: %s", (method, params, refused) => {
    const answer = refusal(method, params, ["bank.example"]);
    if (refused === undefined) expect(answer).toBeUndefined();
    else expect(answer).toContain(refused);
  });
});
