import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { pageSession } from "../../../packages/browser-sdk/src/page-session";

const chromiumPath = [
  chromium.executablePath(),
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((path) => path && existsSync(path));

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const cueState = (page: Page) =>
  page.evaluate(() => {
    const host = document.getElementById("__tiny_agents_agent_cue");
    const cursor = host?.shadowRoot?.lastElementChild as SVGElement | undefined;
    return host
      ? {
          hidden: host.getAttribute("aria-hidden"),
          pointerEvents: getComputedStyle(host).pointerEvents,
          cursor: cursor?.style.transform ?? null,
        }
      : null;
  });

describe.skipIf(!chromiumPath)("agent cue in real Chromium", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chromiumPath, args: ["--no-sandbox"] });
  }, 90_000);
  afterAll(async () => {
    await browser?.close();
  });

  const open = async (cue: boolean) => {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    cleanups.push(() => page.close());
    await page.setContent(
      `<button style="position:absolute;left:100px;top:50px;width:80px;height:20px">Buy</button>`,
    );
    const session = pageSession(
      page,
      { viewportWidth: 400, viewportHeight: 300 },
      { close: async () => {}, cue },
    );
    return { page, session };
  };

  it("glows and moves an agent cursor to what the agent clicks, out of its own view", async () => {
    const { page, session } = await open(true);
    const before = await session.snapshot();
    const ref = /button "Buy" \[ref=(e\d+)\]/.exec(before)![1]!;

    await session.click(ref);

    expect(await cueState(page)).toEqual({
      hidden: "true",
      pointerEvents: "none",
      cursor: "translate(140px, 60px)",
    });
    expect(await session.snapshot()).toBe(before);
    const seen = await session.screenshot();

    await session.hideCue?.();
    expect(await cueState(page)).toBeNull();
    expect((await session.screenshot()).data).toBe(seen.data);
  }, 30_000);

  it("leaves a page it marked at rest, so a live view of it has nothing to stream", async () => {
    const { page, session } = await open(true);
    const ref = /button "Buy" \[ref=(e\d+)\]/.exec(await session.snapshot())![1]!;

    await session.click(ref);

    const endless = await page.evaluate(() => {
      const root = document.getElementById("__tiny_agents_agent_cue")!.shadowRoot!;
      return root
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity)
        .length;
    });
    expect(endless).toBe(0);
  }, 30_000);

  it("draws nothing on a browser nobody watches", async () => {
    const { page, session } = await open(false);
    const ref = /button "Buy" \[ref=(e\d+)\]/.exec(await session.snapshot())![1]!;
    await session.click(ref);
    expect(await cueState(page)).toBeNull();
  }, 30_000);
});

describe.skipIf(!chromiumPath)("a screenshot of a watched 2x browser", () => {
  it("is the page at CSS size, and repaints nothing a live view would show", async () => {
    const dense = await chromium.launch({
      executablePath: chromiumPath,
      args: ["--no-sandbox", "--force-device-scale-factor=2", "--window-size=400,300"],
    });
    cleanups.push(() => dense.close());
    const context = await dense.newContext({ viewport: null });
    const page = await context.newPage();
    await page.setContent(`<h1 style="font:40px sans-serif">Checkout</h1>`);
    const session = pageSession(
      page,
      { viewportWidth: 400, viewportHeight: 300 },
      {
        close: async () => {},
        cue: true,
      },
    );
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));

    const cdp = await context.newCDPSession(page);
    const painted: string[] = [];
    cdp.on("Page.screencastFrame", (frame) => {
      painted.push(frame.data);
      void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId });
    });
    await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
    await expect.poll(() => painted.length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    const atRest = painted.at(-1)!;
    painted.length = 0;

    const shot = await session.screenshot();
    await page.waitForTimeout(500);

    expect(painted.filter((frame) => frame !== atRest)).toEqual([]);
    const image = await page.evaluate(async (data) => {
      const blob = await (await fetch(`data:image/jpeg;base64,${data}`)).blob();
      const bitmap = await createImageBitmap(blob);
      return { width: bitmap.width, height: bitmap.height };
    }, shot.data);
    expect(image).toEqual(viewport);
  }, 60_000);
});
