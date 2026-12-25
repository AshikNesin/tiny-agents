import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { connectBrowser, openLocalBrowser } from "../../../packages/browser-sdk/src/index";

const chromiumPath = [
  chromium.executablePath(),
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const PAGES: Record<string, string> = {
  "/": `<title>Start</title><button onclick="document.body.innerHTML='<p>Clicked</p>'">Go</button>`,
  "/login": `<title>Login</title><label>User <input value="ada"></label><label>Pw <input type="password" value="hunter2secret"></label><iframe srcdoc='<label>Code <input type="password" value="frame-pass-77"></label>'></iframe><label>Q <input type="password" value='a&quot;b: c'></label>`,
};

async function serve(): Promise<number> {
  const server: Server = createServer((req, res) => {
    const page = PAGES[req.url ?? ""];
    res.writeHead(page ? 200 : 404, { "content-type": "text/html" });
    res.end(page ?? "<title>Missing</title>");
  });
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

async function chromeWithDebugPort(): Promise<string> {
  const profile = mkdtempSync(join(tmpdir(), "browser-sdk-cdp-"));
  const child = spawn(
    chromiumPath!,
    [
      "--headless=new",
      "--no-sandbox",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"], detached: true },
  );
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  cleanups.push(async () => {
    process.kill(-child.pid!, "SIGKILL");
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return new Promise((resolve, reject) => {
    let seen = "";
    child.stderr.on("data", (chunk: Buffer) => {
      seen += chunk.toString("utf8");
      const url = /DevTools listening on (ws:\/\/\S+)/.exec(seen)?.[1];
      if (url) resolve(url);
    });
    child.once("exit", (code) => reject(new Error(`Chromium exited (${code}): ${seen}`)));
  });
}

describe.skipIf(!chromiumPath)("connectBrowser against a real CDP endpoint", () => {
  it("drives the page, reports its live page and releases the endpoint on close", async () => {
    const port = await serve();
    const cdpUrl = await chromeWithDebugPort();
    let releases = 0;
    const browser = await connectBrowser({
      cdpUrl: async () => cdpUrl,
      allowedPrivateHosts: "localhost",
      liveUrl: async () => "https://live.example/session/1",
      onClose: () => {
        releases += 1;
      },
    });

    expect(await browser.goto(`http://localhost:${port}/`)).toEqual({
      url: `http://localhost:${port}/`,
      status: 200,
      title: "Start",
    });
    const ref = /button "Go" \[ref=(\w+)\]/.exec(await browser.snapshot())?.[1];
    expect(ref).toBeDefined();
    await browser.click(ref!);
    expect(await browser.text()).toBe("Clicked");
    expect(browser.live?.kind).toBe("url");
    expect(await (browser.live as { url(): Promise<string> }).url()).toBe(
      "https://live.example/session/1",
    );

    await browser.close();
    await browser.close();
    expect(releases).toBe(1);
  }, 30_000);

  it("hides typed passwords from the snapshot, in the page and in frames", async () => {
    const port = await serve();
    const cdpUrl = await chromeWithDebugPort();
    const browser = await connectBrowser({
      cdpUrl: async () => cdpUrl,
      allowedPrivateHosts: "localhost",
    });
    cleanups.push(() => browser.close());

    await browser.goto(`http://localhost:${port}/login`);
    const tree = await browser.snapshot();
    expect(tree).toContain(": ada");
    expect(tree).not.toContain("hunter2secret");
    expect(tree).not.toContain("frame-pass-77");
    expect(tree).not.toContain("b: c");
    expect(tree).toMatch(/textbox "Pw" \[ref=\w+\]: \[hidden password\]/);
  }, 30_000);

  it("returns a 404 as a result", async () => {
    const port = await serve();
    const browser = await connectBrowser({
      cdpUrl: await chromeWithDebugPort(),
      allowedPrivateHosts: "localhost",
    });
    cleanups.push(() => browser.close());

    expect(await browser.goto(`http://localhost:${port}/gone`)).toEqual({
      url: `http://localhost:${port}/gone`,
      status: 404,
      title: "Missing",
    });
    expect(browser.live).toBeUndefined();
  }, 30_000);

  it("refuses a private address that was not allowed", async () => {
    const port = await serve();
    const browser = await connectBrowser({ cdpUrl: await chromeWithDebugPort() });
    cleanups.push(() => browser.close());

    await expect(browser.goto(`http://127.0.0.1:${port}/`)).rejects.toThrow(/private|local/i);
  }, 30_000);
});

describe.skipIf(!chromiumPath)("openLocalBrowser", () => {
  it("starts Chromium on this machine and keeps a profile the caller gave it", async () => {
    const port = await serve();
    const profileDir = mkdtempSync(join(tmpdir(), "browser-sdk-local-"));
    cleanups.push(() => rmSync(profileDir, { recursive: true, force: true }));
    const browser = await openLocalBrowser({
      executablePath: chromiumPath,
      args: ["--no-sandbox"],
      profileDir,
      allowedPrivateHosts: "localhost",
    });

    expect((await browser.goto(`http://localhost:${port}/`)).title).toBe("Start");
    expect(await browser.tabs.list()).toEqual([
      { url: `http://localhost:${port}/`, title: "Start", current: true },
    ]);
    await browser.close();
    expect(existsSync(profileDir)).toBe(true);
  }, 30_000);
});
