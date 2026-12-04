import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it, onTestFailed } from "vite-plus/test";
import { pageSession } from "../../../../packages/sandbox/src/browser-chromium";
import { navigationGuard } from "../../../../packages/sandbox/src/navigation-guard";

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
};

async function serve() {
  const server: Server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGES[req.url ?? ""] ?? "");
  });
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(!chromiumPath)("an agent's tabs in real Chromium", () => {
  it("follows a link into the tab it opened, then switches back and closes it", async () => {
    const started = performance.now();
    const events: string[] = [];
    const log = (event: string) =>
      events.push(`${Math.round(performance.now() - started)}ms ${event}`);
    onTestFailed(() => console.error(`Steps before the failure:\n  ${events.join("\n  ")}`));
    const base = await serve();
    log("serving");
    const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    cleanups.push(() => browser.close());
    browser.on("disconnected", () => log("browser disconnected"));
    const first = await browser.newPage();
    log("browser launched");
    first.context().on("page", (tab) => {
      log(`tab opened: ${tab.url()}`);
      tab.on("crash", () => log("popup crashed"));
    });
    first.on("crash", () => log("first tab crashed"));
    first.on("request", (request) => log(`request ${request.url()}`));
    first.on("requestfailed", (request) =>
      log(`failed ${request.url()}: ${request.failure()?.errorText}`),
    );
    const session = pageSession(first, open, {
      close: async () => {},
      guard: await navigationGuard(browser),
    });
    log("guarded");
    await session.navigate(`${base}/`);
    log("navigated");
    const link = /link "Open item" \[ref=(\w+)\]/.exec(await session.snapshot())?.[1];
    expect(link).toBeDefined();

    expect(await session.click(link!)).toEqual({ url: `${base}/item`, newTab: true });
    log("clicked");
    expect(await session.text!()).toBe("The item");
    log("read the item");
    expect(await session.tabs!()).toEqual([
      { url: `${base}/`, title: "Results", current: false },
      { url: `${base}/item`, title: "Item", current: true },
    ]);

    expect(await session.switchTab!(0)).toEqual({ url: `${base}/`, title: "Results" });
    expect(session.url()).toBe(`${base}/`);
    log("switched back");

    await session.closeTabAt!(1);
    log("closed the item tab");
    expect(await session.tabs!()).toEqual([{ url: `${base}/`, title: "Results", current: true }]);
    await expect(session.closeTabAt!(0)).rejects.toThrow("only tab");
  }, 30_000);
});
