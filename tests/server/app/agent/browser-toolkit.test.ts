import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import {
  conversationBrowserTarget,
  createBrowserSessions,
  createBrowserToolkit,
  isBlockedPrivateUrl,
  type BrowserDriver,
  type BrowserSession,
  type BrowserSessions,
  type BrowserTarget,
  type BrowserToolkitOptions,
  type BrowserTransport,
} from "../../../../packages/agent/src/toolkits/browser";
import type { Capability } from "../../../../packages/agent/src/capabilities";
import { assertRefShape } from "../../../../packages/browser-sdk/src/guard";

let current: BrowserSessions | undefined;
const noBrowser: BrowserTransport = async () => {
  throw new Error("This test opens no browser.");
};
function toolkit(
  options: Omit<BrowserToolkitOptions, "transport" | "sessions"> & {
    transport?: BrowserTransport;
  } = {},
): Capability {
  current = createBrowserSessions({ ...options, transport: options.transport ?? noBrowser });
  return createBrowserToolkit({ ...options, sessions: current });
}
const getLiveBrowserSession = (target: BrowserTarget) => current?.get(target);
const setDriver = (target: BrowserTarget, driver: BrowserDriver) =>
  current!.setDriver(target, driver);
const closeBrowserSession = (target: BrowserTarget) => current!.close(target);
const closeBrowserTab = (target: BrowserTarget) => current!.closeTab(target);
const startBrowserSession = (target: BrowserTarget) => current!.start(target);
const browserOpenState = (target: BrowserTarget) => current!.openState(target);
async function resetBrowserSessionsForTests() {
  const previous = current;
  current = undefined;
  await previous?.closeAll();
}

const TARGET = conversationBrowserTarget(4242);
let unattended = false;

async function run(
  capability: Capability,
  name: string,
  args: Record<string, unknown>,
  conversationId = "4242",
) {
  const tool = capability.extension.tools!.find((t) => t.name === name)!;
  const details: unknown[] = [];
  const result = (await tool.execute(
    args as never,
    {
      conversationId,
      taskId: "1",
      snapshot: async () => (unattended ? { unattended: true, allow: [] } : null),
      memo: (_key: string, value: unknown) => value,
      details: async (d: unknown) => {
        details.push(d);
      },
    } as unknown as ToolExecutionApi,
    BACKGROUND_CONTEXT,
  )) as ToolExecutionResult;
  const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
  const images = (result.output ?? []).filter((b) => b.type === "image");
  return { ...result, text, images, streamedDetails: details };
}

const exec = (capability: Capability, code: string, conversationId = "4242") =>
  run(capability, "browser_run", { code }, conversationId);

function fakeTransport() {
  const log: { method: string; args?: unknown }[] = [];
  let url = "about:blank";
  let snapshotText = '- body [ref=e1]\n  - input [ref=e2]\n  - button "Go" [ref=e3]';
  let pageText = "Hello";
  const history: string[] = [];
  const deaths: (() => void)[] = [];
  const transport: BrowserTransport = async () => {
    const session: BrowserSession = {
      onDisconnect: (listener) => {
        deaths.push(listener);
      },
      url: () => url,
      adoptActiveTab: async () => {
        log.push({ method: "adoptActiveTab" });
      },
      navigate: async (next) => {
        log.push({ method: "navigate", args: next });
        if (url !== "about:blank") history.push(url);
        url = next;
        return { url: next, status: 200 };
      },
      snapshot: async (scope, options) => {
        log.push({ method: "snapshot", args: options ? { scope, ...options } : scope });
        return snapshotText;
      },
      text: async (scope) => {
        log.push({ method: "text", args: scope });
        return pageText;
      },
      waitFor: async (wait) => {
        log.push({ method: "waitFor", args: wait });
        return wait.text !== "Never";
      },
      back: async () => {
        log.push({ method: "back" });
        const previous = history.pop();
        if (!previous) return null;
        url = previous;
        return { url, title: "Earlier page" };
      },
      click: async (ref) => {
        log.push({ method: "click", args: ref });
        return { url };
      },
      locate: async (target, action) => {
        if ("ref" in target) assertRefShape(target.ref);
        log.push({ method: "locate", args: { target, action } });
        if (action.do === "click") {
          log.push({ method: "click", args: "ref" in target ? target.ref : target });
          return { url };
        }
        if (action.do === "fill") {
          log.push({ method: "fill", args: { target, value: action.value } });
          return undefined;
        }
        if (action.do === "text") return pageText;
        if (action.do === "count") return 1;
        return true;
      },
      type: async (ref, text) => {
        log.push({ method: "type", args: { ref, text } });
        return { url };
      },
      press: async (key) => {
        log.push({ method: "press", args: key });
      },
      scroll: async (direction, amount) => {
        log.push({ method: "scroll", args: { direction, amount } });
      },
      screenshot: async () => {
        log.push({ method: "screenshot" });
        return { data: "anBnZGF0YQ==" };
      },
      cdp: async (method, params) => {
        log.push({ method: "cdp", args: { method, params } });
        return { ok: true, method };
      },
      close: async () => {
        log.push({ method: "close" });
      },
    };
    return session;
  };
  return {
    transport,
    log,
    deaths,
    setSnapshot: (t: string) => (snapshotText = t),
    setText: (t: string) => (pageText = t),
    get url() {
      return url;
    },
  };
}

describe("browser toolkit", () => {
  beforeEach(async () => {
    await resetBrowserSessionsForTests();
  });

  it("exposes only the collapsed code-mode, handoff and credential tools", () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    const names = tk.extension.tools!.map((t) => t.name);
    expect(names).toEqual(["browser_run", "browser_handoff"]);
  });

  it("navigates and returns status + final url", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    const r = await exec(tk, 'return await page.goto("https://example.com/");');
    expect(r.isError).toBeUndefined();
    expect(r.text).toContain("200");
    expect(r.text).toContain("example.com");
  });

  it("refuses private hosts unless exempted", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    const denied = await exec(tk, 'await page.goto("http://127.0.0.1:8080/");');
    expect(denied.isError).toBe(true);
    expect(denied.text).toContain("Private");

    const ok = toolkit({
      transport,
      allowedPrivateHosts: "localhost, git.internal",
    });
    const allowed = await exec(ok, 'return await page.goto("http://localhost:9988/");');
    expect(allowed.isError).toBeUndefined();

    const other = await exec(ok, 'await page.goto("http://192.168.1.5/");');
    expect(other.isError).toBe(true);
  });

  it("refuses non-http and credential URLs", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    expect((await exec(tk, 'await page.goto("file:///etc/passwd");')).isError).toBe(true);
    expect((await exec(tk, 'await page.goto("https://user:pass@example.com/");')).isError).toBe(
      true,
    );
    expect((await exec(tk, 'await page.goto("javascript:alert(1)");')).isError).toBe(true);
  });

  it("snapshots, fills and clicks in one script without echoing redundant diffs on pure reads", async () => {
    const { transport, log } = fakeTransport();
    const tk = toolkit({ transport });
    const snap = await exec(tk, "return await page.snapshot();");
    expect(snap.text).toContain("[ref=e2]");
    expect(snap.text).not.toContain("No change on the page.");

    const acted = await exec(
      tk,
      'await page.ref("e2").fill("hello"); await page.ref("e3").click();',
    );
    expect(acted.isError).toBeUndefined();
    expect(log.some((e) => e.method === "fill")).toBe(true);
    expect(log.some((e) => e.method === "click")).toBe(true);
  });

  it("reads a long page in windows instead of cutting it at the top", async () => {
    const { transport, setSnapshot } = fakeTransport();
    const tk = toolkit({ transport });
    const lines = Array.from(
      { length: 1000 },
      (_, i) => `- link "Story ${String(i).padStart(4, "0")}" [ref=e${i}]`,
    );
    setSnapshot(lines.join("\n"));

    const first = await exec(tk, "return await page.snapshot();");
    expect(first.text).toContain('"Story 0000"');
    expect(first.text).not.toContain('"Story 0999"');
    const next = /offset (\d+)/.exec(first.text);
    expect(next).not.toBeNull();

    const second = await exec(tk, `return await page.snapshot({ offset: ${Number(next![1])} });`);
    expect(second.text).toContain('"Story 0999"');
    expect(second.text).not.toContain('"Story 0000"');
    expect(second.text).not.toContain("more characters");
  });

  it("keeps only the snapshot lines a query names, refs included", async () => {
    const { transport, setSnapshot } = fakeTransport();
    const tk = toolkit({ transport });
    setSnapshot(
      '- heading "Cart"\n  - button "Proceed to checkout" [ref=e7]\n  - link "Help" [ref=e8]',
    );

    const found = await exec(tk, 'return await page.snapshot({ query: "Checkout" });');
    expect(found.text).toContain('1 matching line:\n- button "Proceed to checkout" [ref=e7]');
    const none = await exec(tk, 'return await page.snapshot({ query: "coupon" });');
    expect(none.text).toContain('No line matches "coupon".');
  });

  it("snapshots and reads one region by its ref", async () => {
    const { transport, log, setText } = fakeTransport();
    const tk = toolkit({ transport });
    setText("The article body.");
    await exec(tk, 'await page.snapshot({ ref: "e4", interactive: true });');
    const read = await exec(tk, 'return await page.readText({ ref: "e4" });');
    expect(read.text).toBe("Script returned: The article body.");
    expect(log.filter((e) => e.method === "snapshot" || e.method === "text")).toEqual([
      { method: "snapshot", args: { scope: "e4", interactive: true } },
      { method: "text", args: "e4" },
    ]);
    const bad = await exec(tk, 'return await page.readText({ ref: "main" });');
    expect(bad.isError).toBe(true);
  });

  it("goes back a page, and says so when there is none", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    const none = await exec(tk, "return await page.goBack();");
    expect(none.isError).toBeUndefined();
    expect(none.text).toContain("Script returned: null");

    await exec(
      tk,
      'await page.goto("https://example.com/a"); await page.goto("https://example.com/b");',
    );
    const back = await exec(tk, "return await page.goBack();");
    expect(back.text).toContain("https://example.com/a");
    expect(back.text).toContain("Earlier page");
  });

  it("forgets the oldest conversation's page baseline once the cache is full", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport, baselineLimit: 2 });
    await exec(tk, "await page.snapshot();", "1");
    await exec(tk, "await page.snapshot();", "2");
    await exec(tk, "await page.snapshot();", "3");
    const evicted = await exec(tk, 'await page.ref("e3").click();', "1");
    expect(evicted.text).toContain("Page:");
    expect(evicted.text).not.toContain("No change on the page.");
    const kept = await exec(tk, 'await page.ref("e3").click();', "3");
    expect(kept.text).toContain("No change on the page.");
  });

  it("shows a new page's snapshot after navigating, then only what an action changed", async () => {
    const { transport, setSnapshot } = fakeTransport();
    const tk = toolkit({ transport });
    setSnapshot('- heading "Sign up"\n- textbox "Email" [ref=e2]\n- button "Join" [ref=e3]');

    const opened = await exec(tk, 'return await page.goto("https://example.com/join");');
    expect(opened.text).toContain("https://example.com/join");
    expect(opened.text).toContain('Page:\n- heading "Sign up"');

    setSnapshot(
      '- heading "Sign up"\n- textbox "Email" [ref=e2]\n- button "Join" [ref=e3]\n- alert:\n  - text: Email is required',
    );
    const clicked = await exec(tk, 'await page.ref("e3").click();');
    expect(clicked.text).toContain(
      "Changed on the page (+2 -0 lines):\n+ - alert:\n+   - text: Email is required",
    );

    const again = await exec(tk, 'await page.ref("e3").click();');
    expect(again.text).toContain("No change on the page.");
  });

  it("follows a click into the tab it opened, lists the tabs and switches back", async () => {
    const fake = fakeTransport();
    const tabs = [
      { url: "https://example.com/results", title: "Results" },
      { url: "https://example.com/item", title: "Item" },
    ];
    let at = 0;
    const transport: BrowserTransport = async (...args) => ({
      ...(await fake.transport(...args)),
      url: () => tabs[at]!.url,
      locate: async () => {
        at = 1;
        return { url: tabs[1]!.url, newTab: true };
      },
      tabs: async () => tabs.map((tab, i) => ({ ...tab, current: i === at })),
      switchTab: async (index) => {
        at = index;
        return tabs[index]!;
      },
    });
    const tk = toolkit({ transport });
    fake.setSnapshot('- link "Open item" [ref=e5]');
    await exec(tk, "await page.snapshot();");

    fake.setSnapshot('- heading "The item"');
    const clicked = await exec(tk, 'return await page.ref("e5").click();');
    expect(clicked.text).toContain("https://example.com/item");
    expect(clicked.text).toContain('Page:\n- heading "The item"');

    const listed = await exec(tk, "return await page.tabs();");
    expect(listed.text).toContain("https://example.com/results");
    expect(listed.text).toContain("https://example.com/item");

    fake.setSnapshot('- link "Open item" [ref=e5]');
    const back = await exec(tk, "return await page.switchTab(1);");
    expect(back.text).toContain("https://example.com/results");
    expect(back.text).toContain('Page:\n- link "Open item" [ref=e5]');
  });

  it("shows the selected tab's page even when it has the same URL as the last tab", async () => {
    const fake = fakeTransport();
    const transport: BrowserTransport = async (...args) => ({
      ...(await fake.transport(...args)),
      url: () => "https://example.com/feed",
      switchTab: async () => ({ url: "https://example.com/feed" }),
    });
    const tk = toolkit({ transport });
    fake.setSnapshot('- heading "Feed"');
    await exec(tk, "await page.snapshot();");
    const switched = await exec(tk, "await page.switchTab(2);");
    expect(switched.text).toContain('Page:\n- heading "Feed"');
  });

  it("asks for a labeled screenshot and says how many controls it labeled", async () => {
    const fake = fakeTransport();
    const asked: unknown[] = [];
    const transport: BrowserTransport = async (...args) => ({
      ...(await fake.transport(...args)),
      screenshot: async (options) => {
        asked.push(options);
        return { data: "anBn", ...(options?.labels ? { labeled: 3 } : {}) };
      },
    });
    const tk = toolkit({ transport });
    const labeled = await exec(tk, "await page.screenshot({ labels: true });");
    expect(labeled.text).toBe(
      "Screenshot captured as an attachment, 3 controls labeled with refs.",
    );
    expect(labeled.images).toHaveLength(1);
    const plain = await exec(tk, "await page.screenshot();");
    expect(plain.text).toBe("Screenshot captured as an attachment.");
    expect(plain.images).toHaveLength(1);
    expect(asked).toEqual([{ labels: true }, undefined]);
  });

  it("waits for text, and says when it never came", async () => {
    const { transport, log } = fakeTransport();
    const tk = toolkit({ transport });
    const out = await exec(
      tk,
      `return [
        await page.waitFor({ text: "Results" }),
        await page.waitFor({ text: "Never", seconds: 3 }),
        await page.waitFor({ text: "Loading", gone: true }),
      ];`,
    );
    expect(out.text).toBe("Script returned: [true,false,true]");
    expect(log.filter((e) => e.method === "waitFor").map((e) => e.args)).toEqual([
      { text: "Results", gone: false, timeoutMs: 10_000 },
      { text: "Never", gone: false, timeoutMs: 3_000 },
      { text: "Loading", gone: true, timeoutMs: 10_000 },
    ]);
  });

  it("persists scratch store values across calls per conversation and exposes raw cdp", async () => {
    const { transport, log } = fakeTransport();
    const tk = toolkit({ transport });
    await exec(tk, 'await store.set("items", [1, 2, 3]);', "10");
    const read = await exec(
      tk,
      'const items = await store.get("items"); const keys = await store.keys(); return { items, keys };',
      "10",
    );
    expect(read.text).toContain('"items":[1,2,3]');
    expect(read.text).toContain('"keys":["items"]');

    const other = await exec(tk, 'return await store.get("items");', "11");
    expect(other.text).toContain("Script returned: null");

    const cdp = await exec(tk, 'return await page.cdp("Network.getCookies", {});', "10");
    expect(cdp.isError).toBeUndefined();
    expect(cdp.text).toContain("Network.getCookies");
    expect(log.some((e) => e.method === "cdp")).toBe(true);
  });

  it("pauses for owner handoff and resumes with the page they left", async () => {
    const { transport, setSnapshot } = fakeTransport();
    const tk = toolkit({
      transport,
      takeoverWaitMs: 2_000,
    });
    await exec(tk, 'await page.goto("https://example.com/login");');
    const handoff = run(tk, "browser_handoff", { reason: "Complete 2FA sign-in" });
    await new Promise((r) => setTimeout(r, 30));
    expect(getLiveBrowserSession(TARGET)?.driver).toBe("human");
    expect(getLiveBrowserSession(TARGET)?.takeover?.reason).toBe("Complete 2FA sign-in");

    setSnapshot('- heading "Dashboard"');
    await setDriver(TARGET, "agent");
    const done = await handoff;
    expect(done.isError).toBeUndefined();
    expect(done.text).toContain("The owner handed the browser back");
    expect(done.text).toContain('heading "Dashboard"');
    expect(getLiveBrowserSession(TARGET)?.takeover).toBeUndefined();
  });

  it("says the owner has not handed the browser back when the wait runs out", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport, takeoverWaitMs: 20 });
    await exec(tk, 'await page.goto("https://example.com/login");');

    const late = await run(tk, "browser_handoff", { reason: "Complete  2FA sign-in" });

    expect(late.isError).toBe(true);
    expect(late.text).toBe(
      "The owner has not handed the browser back yet. Tell them what you need and stop here.",
    );
    expect(late.details).toEqual({
      takeover: { status: "expired", reason: "Complete 2FA sign-in" },
    });
    expect(late.streamedDetails).toEqual([
      { takeover: { status: "pending", reason: "Complete 2FA sign-in" } },
    ]);
  });

  it("refuses a handoff in a scheduled run, where nobody can take over", async () => {
    unattended = true;
    try {
      const refused = await run(toolkit(), "browser_handoff", { reason: "Sign in" });
      expect(refused.isError).toBe(true);
      expect(refused.text).toBe(
        "Nobody can take over the browser here: this is a scheduled routine run. Finish without it and say what was needed.",
      );
      expect(refused.details).toEqual({ approval: "refused" });
      expect(refused.streamedDetails).toEqual([]);
    } finally {
      unattended = false;
    }
  });

  it("invalid refs are rejected", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    const bad = await exec(tk, 'await page.ref("nope!").click();');
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("Invalid ref");
    const framed = await exec(tk, 'await page.ref("f1e3").click();');
    expect(framed.isError).toBeUndefined();
  });

  it("refuses a script's actions at once while the owner holds the browser, and never runs them later", async () => {
    const { transport, log } = fakeTransport();
    const tk = toolkit({
      transport,
      humanDriverWaitMs: 60_000,
    });
    await exec(tk, 'await page.goto("https://example.com/");');
    await setDriver(TARGET, "human");

    const refused = await exec(
      tk,
      'await page.ref("e3").click(); await page.goto("https://example.com/2"); await page.closeTab(1);',
    );
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("the owner has taken over this browser in the live view");
    expect(refused.text).toContain("failed click");

    await setDriver(TARGET, "agent");
    await new Promise((r) => setTimeout(r, 50));
    expect(log.filter((e) => e.method === "click")).toHaveLength(0);
    expect(log.filter((e) => e.method === "navigate")).toHaveLength(1);
  });

  it("still reads the page while the owner holds the browser", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport });
    await exec(tk, 'await page.goto("https://example.com/");');
    await setDriver(TARGET, "human");
    const read = await exec(tk, "return await page.readText();");
    expect(read.isError).toBeUndefined();
    expect(read.text).toContain("Script returned: Hello");
  });

  it("refuses the rest of a script once the owner takes over in the middle of it", async () => {
    const fake = fakeTransport();
    const transport: BrowserTransport = async (dir, open) => {
      const session = await fake.transport(dir, open);
      return {
        ...session,
        press: async () => {
          await setDriver(TARGET, "human");
        },
      };
    };
    const tk = toolkit({ transport });
    await exec(tk, 'await page.goto("https://example.com/");');
    const done = await exec(tk, 'await page.keyboard.press("Tab"); await page.ref("e3").click();');
    expect(done.isError).toBe(true);
    expect(done.text).toContain("ok press Tab");
    expect(done.text).toContain("failed click");
    expect(fake.log.filter((e) => e.method === "click")).toHaveLength(0);
  });

  it("closeBrowserSession removes the session so the next call reopens", async () => {
    const { transport, log } = fakeTransport();
    const tk = toolkit({ transport });
    await exec(tk, 'await page.goto("https://example.com/");');
    expect(getLiveBrowserSession(TARGET)).toBeDefined();
    await closeBrowserSession(TARGET);
    expect(getLiveBrowserSession(TARGET)).toBeUndefined();
    expect(log.some((e) => e.method === "close")).toBe(true);
    const dials = log.filter((e) => e.method === "navigate").length;
    await exec(tk, 'await page.goto("https://example.com/2");');
    expect(log.filter((e) => e.method === "navigate").length).toBeGreaterThan(dials);
  });

  it("drops a browser that died so the next call opens a fresh one", async () => {
    const { transport, log, deaths } = fakeTransport();
    const tk = toolkit({ transport });
    await exec(tk, 'await page.goto("https://example.com/");');
    expect(getLiveBrowserSession(TARGET)).toBeDefined();
    expect(deaths).toHaveLength(1);

    deaths[0]!();
    expect(getLiveBrowserSession(TARGET)).toBeUndefined();
    expect(log.filter((e) => e.method === "close")).toHaveLength(1);
    const next = await exec(tk, 'await page.goto("https://example.com/2");');
    expect(next.isError).toBeUndefined();
    expect(deaths).toHaveLength(2);
    expect(getLiveBrowserSession(TARGET)).toBeDefined();
  });

  it("does not keep action tools waiting on an owner whose browser died", async () => {
    const { transport, deaths } = fakeTransport();
    const tk = toolkit({
      transport,
      humanDriverWaitMs: 60_000,
    });
    await exec(tk, "await page.snapshot();");
    await setDriver(TARGET, "human");
    const pending = current!.actionTurn(TARGET).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 300));

    deaths[0]!();
    let wait: ReturnType<typeof setTimeout> | undefined;
    const outcome = await Promise.race([
      pending.then(() => "released"),
      new Promise((r) => (wait = setTimeout(() => r("still waiting"), 1500))),
    ]).finally(() => clearTimeout(wait));
    expect(outcome).toBe("released");
  });

  it("ignores a death reported by a session that was already closed or replaced", async () => {
    const { transport, log, deaths } = fakeTransport();
    const tk = toolkit({ transport });
    await exec(tk, "await page.snapshot();");
    await closeBrowserSession(TARGET);
    await exec(tk, "await page.snapshot();");
    const fresh = getLiveBrowserSession(TARGET);
    expect(deaths).toHaveLength(2);
    expect(log.filter((e) => e.method === "close")).toHaveLength(1);

    deaths[0]!();
    expect(getLiveBrowserSession(TARGET)).toBe(fresh);
    expect(log.filter((e) => e.method === "close")).toHaveLength(1);
  });

  it("isBlockedPrivateUrl knows exemptions", () => {
    expect(isBlockedPrivateUrl("https://example.com/")).toBe(false);
    expect(isBlockedPrivateUrl("http://localhost:1/")).toBe(true);
    expect(isBlockedPrivateUrl("http://localhost:1/", "localhost")).toBe(false);
    expect(isBlockedPrivateUrl("http://127.0.0.1:1/", "localhost")).toBe(true);
  });

  it("releasing control makes the agent adopt the tab the owner left in front", async () => {
    const { transport, log } = fakeTransport();
    const tk = toolkit({ transport });
    await exec(tk, "await page.snapshot();");
    await setDriver(TARGET, "agent");
    expect(log.filter((e) => e.method === "adoptActiveTab")).toHaveLength(0);
    await setDriver(TARGET, "human");
    expect(log.filter((e) => e.method === "adoptActiveTab")).toHaveLength(0);
    await setDriver(TARGET, "agent");
    expect(log.filter((e) => e.method === "adoptActiveTab")).toHaveLength(1);
    expect(getLiveBrowserSession(TARGET)?.driver).toBe("agent");
  });

  it("an owner-started open and a tool call share one launch and report the phase", async () => {
    const { transport: inner, log } = fakeTransport();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let dials = 0;
    const transport: BrowserTransport = async (dir, open) => {
      dials += 1;
      open.onPhase?.("installing");
      await gate;
      return inner(dir, open);
    };
    const tk = toolkit({ transport });

    const started = startBrowserSession(TARGET);
    const tool = exec(tk, "await page.snapshot();");
    await new Promise((r) => setTimeout(r, 20));
    expect(browserOpenState(TARGET)).toEqual({ opening: true, phase: "installing" });
    expect(getLiveBrowserSession(TARGET)).toBeUndefined();

    release();
    await started;
    await tool;
    expect(dials).toBe(1);
    expect(log.filter((e) => e.method === "snapshot")).toHaveLength(1);
    expect(browserOpenState(TARGET)).toEqual({ opening: false, error: undefined });
    expect(getLiveBrowserSession(TARGET)).toBeDefined();
  });

  it("remembers why the last open failed until the next attempt", async () => {
    toolkit({
      transport: async () => {
        throw new Error("VM exec failed: no sudo");
      },
    });
    await expect(startBrowserSession(TARGET)).rejects.toThrow("no sudo");
    const failed = browserOpenState(TARGET);
    expect(failed.opening).toBe(false);
    expect(failed.opening === false && failed.error).toContain("no sudo");

    const { transport } = fakeTransport();
    toolkit({ transport });
    await startBrowserSession(TARGET);
    expect(browserOpenState(TARGET)).toEqual({ opening: false, error: undefined });
  });
});

describe("shared browser profiles", () => {
  beforeEach(async () => {
    await resetBrowserSessionsForTests();
  });

  const resolveTarget = (conversationId: number) => ({
    profile: "shared",
    tab: `bot-${conversationId}`,
  });
  const SHARED = { profile: "shared", tab: "bot-1" };

  function tabbedTransport() {
    const log: string[] = [];
    let launches = 0;
    let opened = 0;
    const tab = (name: string): BrowserSession => ({
      url: () => `https://${name}.example/`,
      adoptActiveTab: async () => void log.push(`${name}:adopt`),
      focus: async () => void log.push(`${name}:focus`),
      navigate: async (url) => {
        log.push(`${name}:navigate`);
        return { url, status: 200 };
      },
      snapshot: async () => {
        log.push(`${name}:snapshot`);
        return "- body [ref=e1]";
      },
      click: async (ref) => {
        log.push(`${name}:click`);
        return { url: ref };
      },
      locate: async (target, action) => {
        if (action.do === "click") {
          log.push(`${name}:click`);
          return { url: "ref" in target ? target.ref : "" };
        }
        return null;
      },
      type: async () => ({ url: "" }),
      press: async () => {},
      scroll: async () => {},
      screenshot: async () => ({ data: "" }),
      close: async () => void log.push(`${name}:close`),
    });
    const transport: BrowserTransport = async () => {
      launches += 1;
      return { ...tab("t0"), openTab: async () => tab(`t${++opened}`) };
    };
    return {
      transport,
      log,
      get launches() {
        return launches;
      },
    };
  }

  it("gives agents on one profile one browser, each in a tab of its own", async () => {
    const fake = tabbedTransport();
    const tk = toolkit({
      transport: fake.transport,
      resolveTarget,
    });
    await Promise.all([
      exec(tk, 'await page.goto("https://a.example/");', "1"),
      exec(tk, 'await page.goto("https://b.example/");', "2"),
    ]);
    expect(fake.launches).toBe(1);
    expect(fake.log.filter((e) => e.endsWith(":navigate")).sort()).toEqual([
      "t0:navigate",
      "t1:navigate",
    ]);
    expect([...getLiveBrowserSession(SHARED)!.tabs.keys()].sort()).toEqual(["bot-1", "bot-2"]);
    await exec(tk, "await page.snapshot();", "2");
    expect(fake.log).toContain("t1:snapshot");
  });

  it("closes a deleted agent's own tab and leaves the others (issue #88)", async () => {
    const fake = tabbedTransport();
    const tk = toolkit({
      transport: fake.transport,
      resolveTarget,
    });
    await exec(tk, 'await page.goto("https://a.example/");', "1");
    await exec(tk, 'await page.goto("https://b.example/");', "2");

    await closeBrowserTab({ profile: "shared", tab: "bot-2" });
    expect(fake.log).toContain("t1:close");
    expect(fake.log).not.toContain("t0:close");
    expect([...getLiveBrowserSession(SHARED)!.tabs.keys()]).toEqual(["bot-1"]);
  });

  it("blanks the browser's first tab instead of closing the browser, then closes it once unused", async () => {
    const fake = tabbedTransport();
    const tk = toolkit({
      transport: fake.transport,
      resolveTarget,
    });
    await exec(tk, 'await page.goto("https://a.example/");', "1");
    await exec(tk, 'await page.goto("https://b.example/");', "2");
    const navigations = fake.log.filter((entry) => entry === "t0:navigate").length;

    await closeBrowserTab({ profile: "shared", tab: "bot-1" });
    expect(fake.log.filter((entry) => entry === "t0:navigate")).toHaveLength(navigations + 1);
    expect(fake.log).not.toContain("t0:close");
    expect([...getLiveBrowserSession(SHARED)!.tabs.keys()]).toEqual(["bot-2"]);

    await closeBrowserTab({ profile: "shared", tab: "bot-2" });
    expect(fake.log).toContain("t0:close");
    expect(getLiveBrowserSession(SHARED)).toBeUndefined();
  });

  it("brings an agent's tab to the front when another agent acted in between", async () => {
    const fake = tabbedTransport();
    const tk = toolkit({
      transport: fake.transport,
      resolveTarget,
    });
    await exec(tk, "await page.snapshot();", "1");
    await exec(tk, "await page.snapshot();", "1");
    expect(fake.log.filter((e) => e.endsWith(":focus"))).toEqual([]);
    await exec(tk, "await page.snapshot();", "2");
    await exec(tk, "await page.snapshot();", "1");
    await exec(tk, "await page.snapshot();", "1");
    expect(fake.log.filter((e) => e.endsWith(":focus"))).toEqual(["t1:focus", "t0:focus"]);
  });

  it("refuses every agent in the browser while the owner drives, and hands back one tab", async () => {
    const fake = tabbedTransport();
    const tk = toolkit({
      transport: fake.transport,
      resolveTarget,
      humanDriverWaitMs: 5000,
    });
    await exec(tk, "await page.snapshot();", "1");
    await exec(tk, "await page.snapshot();", "2");
    await setDriver(SHARED, "human");
    for (const chat of ["1", "2"]) {
      const refused = await exec(tk, 'await page.ref("e1").click();', chat);
      expect(refused.text).toContain("the owner has taken over this browser");
    }
    expect(fake.log.filter((e) => e.endsWith(":click"))).toEqual([]);

    await setDriver({ profile: "shared", tab: "bot-2" }, "agent");
    expect((await exec(tk, 'await page.ref("e1").click();', "2")).isError).toBeUndefined();
    expect(fake.log).toContain("t1:click");
    expect(fake.log.filter((e) => e.endsWith(":adopt"))).toEqual(["t1:adopt"]);
  });

  it("lets agents share the one tab where the transport cannot open tabs", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({ transport, resolveTarget });
    await exec(tk, "await page.snapshot();", "1");
    await exec(tk, "await page.snapshot();", "2");
    const browser = getLiveBrowserSession(SHARED)!;
    expect(browser.tabs.get("bot-1")).toBe(browser.session);
    expect(browser.tabs.get("bot-2")).toBe(browser.session);
  });

  it("refuses a profile name that is not a plain directory name", async () => {
    const { transport } = fakeTransport();
    const tk = toolkit({
      transport,
      resolveTarget: () => ({ profile: "../escape", tab: "x" }),
    });
    const r = await exec(tk, "await page.snapshot();");
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Invalid browser profile");
  });
  it("tells a chat when another chat drove the same tab moments ago", async () => {
    const { transport } = fakeTransport();
    const sameTab = () => ({ profile: "shared", tab: "bot-7" });
    const tk = toolkit({ transport, resolveTarget: sameTab });
    const first = await exec(tk, 'await page.goto("https://example.com/");', "1");
    expect(first.text).not.toContain("another chat");
    const other = await exec(tk, "return await page.url();", "2");
    expect(other.text).toContain("Note: another chat is using this browser tab too");
    const again = await exec(tk, "return await page.url();", "2");
    expect(again.text).not.toContain("another chat");
  });

  it("does not warn about a chat that last used the tab long ago", async () => {
    const { transport } = fakeTransport();
    let now = 1_000_000;
    const clock = {
      now: () => now,
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
      setInterval: () => 0,
      clearInterval: () => undefined,
    };
    const sameTab = () => ({ profile: "shared", tab: "bot-7" });
    const tk = toolkit({ transport, resolveTarget: sameTab, clock });
    await exec(tk, 'await page.goto("https://example.com/");', "1");
    now += 6 * 60_000;
    const later = await exec(tk, "return await page.url();", "2");
    expect(later.text).not.toContain("another chat");
  });
});
