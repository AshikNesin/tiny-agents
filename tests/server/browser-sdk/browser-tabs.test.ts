import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { pageSession } from "../../../packages/browser-sdk/src/page-session";
import { navigationGuard } from "../../../packages/browser-sdk/src/navigation-guard";

const chromiumPath = [
  chromium.executablePath(),
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));

const open = { viewportWidth: 1280, viewportHeight: 800, allowedPrivateHosts: "localhost" };

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const PAGES: Record<string, string> = {
  "/": `<title>Results</title><a href="/item" target="_blank">Open item</a>`,
  "/item": `<title>Item</title><h1>The item</h1>`,
  "/late": `<title>Late</title><a href="/item" target="_blank" onclick="event.preventDefault(); setTimeout(() => window.open('/item'), 1200)">Open late</a>`,
  "/never": `<title>Never</title><a href="/item" target="_blank" onclick="event.preventDefault()">Open nothing</a>`,
  "/sneak": `<title>Sneak</title><button onclick="const at = location.port; setTimeout(() => window.open('http://127.0.0.2:' + at + '/item'), 1200)">Open quietly</button>`,
  "/slow": `<title>Slow</title><button onclick="const end = Date.now() + 800; while (Date.now() < end); window.open('/item')">Open slowly</button>`,
};

async function serve() {
  const server: Server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGES[req.url ?? ""] ?? "");
  });
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(!chromiumPath)("an agent's tabs in real Chromium", () => {
  it("follows a link into the tab it opened, then switches back and closes it", async () => {
    const base = await serve();
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    cleanups.push(() => browser.close());
    const session = pageSession(await browser.newPage(), open, {
      close: async () => {},
      guard: await navigationGuard(browser),
    });
    await session.navigate(`${base}/`);
    const link = /link "Open item" \[ref=(\w+)\]/.exec(await session.snapshot())?.[1];
    expect(link).toBeDefined();

    expect(await session.click(link!)).toEqual({ url: `${base}/item`, newTab: true });
    expect(await session.text!()).toBe("The item");
    expect(await session.tabs!()).toEqual([
      { url: `${base}/`, title: "Results", current: false },
      { url: `${base}/item`, title: "Item", current: true },
    ]);

    expect(await session.switchTab!(0)).toEqual({ url: `${base}/`, title: "Results" });
    expect(session.url()).toBe(`${base}/`);

    await session.closeTabAt!(1);
    expect(await session.tabs!()).toEqual([{ url: `${base}/`, title: "Results", current: true }]);
    await expect(session.closeTabAt!(0)).rejects.toThrow("only tab");
  }, 30_000);

  it("follows a tab that a slow click handler opens", async () => {
    const base = await serve();
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    cleanups.push(() => browser.close());
    const session = pageSession(await browser.newPage(), open, {
      close: async () => {},
      guard: await navigationGuard(browser),
    });
    await session.navigate(`${base}/slow`);
    const button = /button "Open slowly" \[ref=(\w+)\]/.exec(await session.snapshot())?.[1];
    expect(button).toBeDefined();

    expect(await session.click(button!)).toEqual({ url: `${base}/item`, newTab: true });
    expect(await session.text!()).toBe("The item");
  }, 30_000);

  it("waits for the tab of a link that says it opens one, when it comes late", async () => {
    const base = await serve();
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    cleanups.push(() => browser.close());
    const session = pageSession(await browser.newPage(), open, {
      close: async () => {},
      guard: await navigationGuard(browser),
    });
    await session.navigate(`${base}/late`);
    const link = /link "Open late" \[ref=(\w+)\]/.exec(await session.snapshot())?.[1];
    expect(link).toBeDefined();

    expect(await session.click(link!)).toEqual({ url: `${base}/item`, newTab: true });
  }, 30_000);

  it("gives up within four seconds on a link whose tab never opens", async () => {
    const base = await serve();
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    cleanups.push(() => browser.close());
    const session = pageSession(await browser.newPage(), open, {
      close: async () => {},
      guard: await navigationGuard(browser),
    });
    await session.navigate(`${base}/never`);
    const link = /link "Open nothing" \[ref=(\w+)\]/.exec(await session.snapshot())?.[1];
    expect(link).toBeDefined();

    const started = Date.now();
    expect(await session.click(link!)).toEqual({ url: `${base}/never` });
    expect(Date.now() - started).toBeLessThan(4_000);
  }, 30_000);

  it("closes a tab at a private address that opens after the click has returned", async () => {
    const base = await serve();
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    cleanups.push(() => browser.close());
    const page = await browser.newPage();
    const unguardedNetwork = {
      watch: async () => "frame",
      unwatch: () => {},
      mark: () => 0,
      refusedSince: () => undefined,
      onOpenedTabGone: () => () => {},
    };
    const session = pageSession(page, open, { close: async () => {}, guard: unguardedNetwork });
    await session.navigate(`${base}/sneak`);
    const button = /button "Open quietly" \[ref=(\w+)\]/.exec(await session.snapshot())?.[1];
    expect(button).toBeDefined();

    const opened = new Promise<string>((resolve) =>
      page
        .context()
        .once("page", (tab) => void tab.waitForLoadState().then(() => resolve(tab.url()))),
    );
    expect(await session.click(button!)).toEqual({ url: `${base}/sneak` });
    expect(await opened).toBe(`http://127.0.0.2:${new URL(base).port}/item`);
    await expect
      .poll(() =>
        page
          .context()
          .pages()
          .map((tab) => tab.url()),
      )
      .toEqual([`${base}/sneak`]);
  }, 30_000);
});
