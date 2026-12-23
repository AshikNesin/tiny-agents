import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { pageSession } from "../../../packages/browser-sdk/src/page-session";

const chromiumPath = [
  chromium.executablePath(),
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));

const open = { viewportWidth: 1280, viewportHeight: 800 };

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const PAGE = `
  <button>Buy</button>
  <button disabled>Sold out</button>
  <input aria-label="Name">
  <div class="cookie-wall" style="position:fixed;top:0;left:0;width:100%;height:60px;background:#eee">Accept cookies</div>
`;

async function sessionOn(html: string) {
  const browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
  cleanups.push(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(html);
  const session = pageSession(page, open, { close: async () => {} });
  const tree = await session.snapshot();
  const refOf = (label: string) =>
    new RegExp(`${label} \\[(?:disabled\\] \\[)?ref=(\\w+)\\]`).exec(tree)?.[1] ?? "";
  return { session, refOf };
}

describe.skipIf(!chromiumPath)("a failed click or type tells the agent why, in one line", () => {
  it("names the overlay that covers the target", async () => {
    const { session, refOf } = await sessionOn(PAGE);
    await expect(session.click(refOf('button "Buy"'))).rejects.toThrow(
      `${refOf('button "Buy"')} is covered by <div class="cookie-wall">Accept cookies</div>. Close or accept that first (find it with page.snapshot()), then try again. Nothing was done.`,
    );
  }, 30_000);

  it("says a control is disabled", async () => {
    const { session, refOf } = await sessionOn("<button disabled>Sold out</button>");
    const ref = refOf('button "Sold out"');
    await expect(session.click(ref)).rejects.toThrow(`${ref} is disabled. Nothing was done.`);
  }, 30_000);

  it("fails at once on a ref that is not on the page, without the call log", async () => {
    const { session } = await sessionOn("<button>Buy</button>");
    const started = Date.now();
    const failure = await session.type("e99", "hello").catch((error: Error) => error);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect((failure as Error).message).toBe(
      "e99 is not on the page now. Refs change when the page changes: call page.snapshot() for new refs. Nothing was done.",
    );
  }, 30_000);
});
