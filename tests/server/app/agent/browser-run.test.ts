import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { pageSession } from "../../../../packages/browser-sdk/src/local";
import { navigationGuard } from "../../../../packages/browser-sdk/src/navigation-guard";
import {
  createBrowserSessions,
  createBrowserToolkit,
  type BrowserSessions,
  type BrowserTransport,
} from "../../../../packages/agent/src/toolkits/browser";

const chromiumPath = [
  chromium.executablePath(),
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));

const PAGES: Record<string, string> = {
  "/signup": `<title>Sign up</title><main>
    <label>Email <input name="email"></label>
    <label>Plan <select name="plan"><option>free</option><option>pro</option></select></label>
    <label><input type="checkbox" name="agree"> I agree</label>
    <button onclick="setTimeout(() => {
      document.querySelector('main').innerHTML = '<p>Thanks, ' + document.querySelector('[name=email]').value +
        ' (' + document.querySelector('[name=plan]').value + ', ' + document.querySelector('[name=agree]').checked + ')</p>';
    }, 300)">Continue</button></main>`,
  "/wall": `<title>Wall</title><label>Email <input name="email"></label><button>Buy</button>
    <div class="cookie-wall" style="position:fixed;inset:0;background:#eee">Accept cookies</div>`,
};

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function serve(): Promise<string> {
  const server: Server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(PAGES[req.url ?? ""] ?? "<title>Missing</title>");
  });
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://localhost:${(server.address() as AddressInfo).port}`;
}

describe.skipIf(!chromiumPath)("browser_run drives a real page with one script", () => {
  let browser: Browser;
  let sessions: BrowserSessions;
  let profiles: string;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
    profiles = mkdtempSync(join(tmpdir(), "browser-run-"));
  }, 90_000);
  afterAll(async () => {
    await sessions?.closeAll();
    await browser?.close();
    rmSync(profiles, { recursive: true, force: true });
  });

  async function runScript(code: string) {
    const transport: BrowserTransport = async (_dir, open) => {
      const context = await browser.newContext();
      return pageSession(await context.newPage(), open, {
        close: () => context.close(),
        guard: await navigationGuard(browser),
      });
    };
    await sessions?.closeAll();
    sessions = createBrowserSessions({
      transport,
      profilesDir: profiles,
      allowedPrivateHosts: "localhost",
    });
    const capability = createBrowserToolkit({ sessions });
    const tool = capability.extension.tools!.find((t) => t.name === "browser_run")!;
    const result = (await tool.execute(
      { code } as never,
      { conversationId: "77" } as unknown as ToolExecutionApi,
      BACKGROUND_CONTEXT,
    )) as ToolExecutionResult;
    const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
    return { isError: result.isError === true, text };
  }

  it("fills a form, submits it and returns what the page says", async () => {
    const base = await serve();
    const { isError, text } = await runScript(`
      await page.goto("${base}/signup");
      await page.getByLabel("Email").fill("a@b.com");
      await page.getByLabel("Plan").selectOption("pro");
      await page.getByRole("checkbox", { name: "I agree" }).check();
      await page.getByRole("button", { name: "Continue" }).click();
      await page.getByText("Thanks").waitFor();
      return await page.locator("main").innerText();
    `);
    expect(isError).toBe(false);
    expect(text).toContain('Script returned: "Thanks, a@b.com (pro, true)"');
  }, 60_000);

  it("on failure, says why and lists the page calls made so far", async () => {
    const base = await serve();
    const { isError, text } = await runScript(`
      await page.goto("${base}/wall");
      await page.getByRole("button", { name: "Buy" }).click();
    `);
    expect(isError).toBe(true);
    expect(text).toContain(
      'button "Buy" is covered by <div class="cookie-wall">Accept cookies</div>.',
    );
    expect(text).toContain(
      `2 page calls made:\nok goto ${base}/wall\nfailed click {"role":"button","name":"Buy"}`,
    );
  }, 60_000);

  it("refuses a private address the bot may not open", async () => {
    const { isError, text } = await runScript(`await page.goto("http://192.168.1.5/");`);
    expect(isError).toBe(true);
    expect(text).toContain("1 page call made:\nfailed goto http://192.168.1.5/");
    expect(text).toMatch(/[Pp]rivate/);
  }, 60_000);
});
