import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { tool } from "../toolkit";
import {
  assertRefShape,
  checkNavigableUrl,
  describeBrowserError,
  filterSnapshot,
  pageWindow,
  type BrowserSession,
  type LocatorAction,
  type LocatorTarget,
} from "@tiny-agents/sandbox/browser";
import type { BrowserPage, PageTurn } from "./browser-page";
import { fail } from "./result";

const RUN_TIMEOUT_MS = 60_000;
const MAX_PAGE_CALLS = 50;
const VALUE_LIMIT = 4_000;
const READ_LIMIT = 20_000;
const RETURN_TEXT_LIMIT = READ_LIMIT + 512;
const LOG_LIMIT = 20;
const STORE_LIMIT = 128;
const STORE_BYTES = 64 * 1024;
const MAX_SCREENSHOTS = 4;
const OWNER_HOLDS =
  "Refused: the owner has taken over this browser in the live view, so this step did not run. " +
  "Until they hand it back, nothing may be clicked, typed, navigated or closed; reading the " +
  "page still works. Wait for them (or ask them in chat), then run the remaining steps again.";

const PRELUDE = `
const __find = (t) => ({
  click: () => __browser({ op: "locate", target: t, action: { do: "click" } }),
  fill: (value) => __browser({ op: "locate", target: t, action: { do: "fill", value: String(value) } }),
  selectOption: (value) => __browser({ op: "locate", target: t, action: { do: "select", value: String(value) } }),
  check: () => __browser({ op: "locate", target: t, action: { do: "check", checked: true } }),
  uncheck: () => __browser({ op: "locate", target: t, action: { do: "check", checked: false } }),
  innerText: () => __browser({ op: "locate", target: t, action: { do: "text" } }),
  count: () => __browser({ op: "locate", target: t, action: { do: "count" } }),
  waitFor: (o = {}) => __browser({ op: "locate", target: t, action: { do: "wait", state: o.state === "hidden" || o.state === "detached" ? "hidden" : "visible", timeoutMs: Math.min(o.timeout ?? 10000, 30000) } }),
  nth: (n) => __find({ ...t, nth: n }),
  first: () => __find({ ...t, nth: 0 }),
  last: () => __find({ ...t, nth: -1 }),
  getByRole: (role, o = {}) => __find({ role, name: o.name, exact: o.exact, within: t }),
  getByText: (text, o = {}) => __find({ text, exact: o.exact, within: t }),
  getByLabel: (label, o = {}) => __find({ label, exact: o.exact, within: t }),
  getByPlaceholder: (placeholder, o = {}) => __find({ placeholder, exact: o.exact, within: t }),
  locator: (css) => __find({ css, within: t }),
});
const page = {
  goto: (url) => __browser({ op: "goto", url: String(url) }),
  goBack: () => __browser({ op: "back" }),
  url: () => __browser({ op: "url" }),
  ref: (ref) => __find({ ref }),
  getByRole: (role, o = {}) => __find({ role, name: o.name, exact: o.exact }),
  getByText: (text, o = {}) => __find({ text, exact: o.exact }),
  getByLabel: (label, o = {}) => __find({ label, exact: o.exact }),
  getByPlaceholder: (placeholder, o = {}) => __find({ placeholder, exact: o.exact }),
  locator: (css) => __find({ css }),
  keyboard: { press: (key) => __browser({ op: "press", key: String(key) }) },
  snapshot: (o = {}) => __browser({
    op: "snapshot",
    ref: o.ref ?? null,
    query: o.query ?? null,
    offset: o.offset ?? 0,
    interactive: Boolean(o.interactive),
  }),
  readText: (o = {}) => __browser({
    op: "readText",
    ref: o.ref ?? null,
    offset: o.offset ?? 0,
  }),
  scroll: (direction = "down", amount = 600) => __browser({
    op: "scroll",
    direction: direction === "up" ? "up" : "down",
    amount: Number(amount),
  }),
  waitFor: (o = {}) => __browser({
    op: "waitFor",
    text: o.text ?? null,
    gone: Boolean(o.gone),
    seconds: o.seconds ?? null,
  }),
  tabs: () => __browser({ op: "tabs" }),
  switchTab: (index) => __browser({ op: "switchTab", index: Number(index) }),
  closeTab: (index) => __browser({ op: "closeTab", index: Number(index) }),
  screenshot: (o = {}) => __browser({ op: "screenshot", labels: Boolean(o.labels) }),
  cdp: (method, params = {}) => __browser({ op: "cdp", method: String(method), params }),
};
const store = {
  get: (key) => __browser({ op: "storeGet", key: String(key) }),
  set: (key, value) => __browser({ op: "storeSet", key: String(key), value }),
  delete: (key) => __browser({ op: "storeDelete", key: String(key) }),
  keys: () => __browser({ op: "storeKeys" }),
};
`;

type Call =
  | { op: "goto"; url: string }
  | { op: "back" }
  | { op: "url" }
  | { op: "press"; key: string }
  | {
      op: "snapshot";
      ref: string | null;
      query: string | null;
      offset: number;
      interactive: boolean;
    }
  | { op: "readText"; ref: string | null; offset: number }
  | { op: "scroll"; direction: "up" | "down"; amount: number }
  | { op: "waitFor"; text: string | null; gone: boolean; seconds: number | null }
  | { op: "tabs" }
  | { op: "switchTab"; index: number }
  | { op: "closeTab"; index: number }
  | { op: "screenshot"; labels: boolean }
  | { op: "cdp"; method: string; params?: Record<string, unknown> }
  | { op: "storeGet"; key: string }
  | { op: "storeSet"; key: string; value: unknown }
  | { op: "storeDelete"; key: string }
  | { op: "storeKeys" }
  | { op: "locate"; target: LocatorTarget; action: LocatorAction | { do: "click" } };

const KEYS = new Set([
  "Enter",
  "Tab",
  "Escape",
  "Backspace",
  "Delete",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

function shown(call: Call): string {
  if (call.op === "goto") return `goto ${call.url}`;
  if (call.op === "press") return `press ${call.key}`;
  if (call.op === "snapshot") return call.query ? `snapshot "${call.query}"` : "snapshot";
  if (call.op === "readText") return call.ref ? `readText ${call.ref}` : "readText";
  if (call.op === "scroll") return `scroll ${call.direction}`;
  if (call.op === "waitFor") return call.text ? `waitFor "${call.text}"` : "waitFor";
  if (call.op === "switchTab") return `switchTab ${call.index}`;
  if (call.op === "closeTab") return `closeTab ${call.index}`;
  if (call.op === "screenshot") return call.labels ? "screenshot (labels)" : "screenshot";
  if (call.op === "cdp") return `cdp ${call.method}`;
  if (call.op !== "locate") return call.op;
  const { target, action } = call;
  const what = JSON.stringify(
    Object.fromEntries(Object.entries(target).filter(([k]) => k !== "within")),
  );
  return `${action.do} ${what}${target.within ? " (within)" : ""}`;
}

function isMutatingCall(call: Call): boolean {
  if (
    call.op === "url" ||
    call.op === "snapshot" ||
    call.op === "readText" ||
    call.op === "waitFor" ||
    call.op === "tabs" ||
    call.op === "screenshot" ||
    call.op === "storeGet" ||
    call.op === "storeSet" ||
    call.op === "storeDelete" ||
    call.op === "storeKeys"
  ) {
    return false;
  }
  if (call.op === "locate") {
    return call.action.do !== "text" && call.action.do !== "count" && call.action.do !== "wait";
  }
  return true;
}

function cap(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}… (${text.length} chars)` : text;
}

function createScratchStores() {
  const buckets = new Map<string, Map<string, string>>();
  const bucketFor = (id: string) => {
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = new Map();
      buckets.set(id, bucket);
      while (buckets.size > STORE_LIMIT) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
    }
    return bucket;
  };
  return {
    get(id: string, key: string): unknown {
      const raw = buckets.get(id)?.get(key);
      return raw === undefined ? null : JSON.parse(raw);
    },
    set(id: string, key: string, value: unknown): void {
      const bucket = bucketFor(id);
      const serialized = JSON.stringify(value ?? null);
      let bytes = serialized.length;
      for (const [k, v] of bucket) if (k !== key) bytes += v.length;
      if (bytes > STORE_BYTES) {
        throw new Error(`Scratch store limit (${STORE_BYTES} bytes) exceeded; delete old keys.`);
      }
      bucket.set(key, serialized);
    },
    delete(id: string, key: string): boolean {
      return buckets.get(id)?.delete(key) ?? false;
    },
    keys(id: string): string[] {
      return [...(buckets.get(id)?.keys() ?? [])];
    },
  };
}

export function createBrowserRunTool(page: BrowserPage) {
  const stores = createScratchStores();

  const run = async (api: ToolExecutionApi, code: string): Promise<ToolExecutionResult> => {
    const conversationKey = String(api.conversationId);
    let mutated = false;
    let otherTab = false;
    let actionReady = false;
    const shots: { data: string; labeled?: number }[] = [];

    const perform = async (turn: PageTurn, call: Call): Promise<unknown> => {
      const session: BrowserSession = turn.session;
      if (call.op === "storeGet") return stores.get(conversationKey, call.key);
      if (call.op === "storeSet") {
        stores.set(conversationKey, call.key, call.value);
        return true;
      }
      if (call.op === "storeDelete") return stores.delete(conversationKey, call.key);
      if (call.op === "storeKeys") return stores.keys(conversationKey);

      if (isMutatingCall(call)) {
        if (turn.ownerHolds()) throw new Error(OWNER_HOLDS);
        if (!actionReady) {
          await page.actionTurn(api);
          actionReady = true;
        }
        mutated = true;
      }

      if (call.op === "goto") {
        const result = await session.navigate(checkNavigableUrl(call.url, page.exemptHosts).href);
        return {
          url: result.url,
          status: result.status,
          ...(result.title ? { title: result.title } : {}),
        };
      }
      if (call.op === "back") {
        if (!session.back) throw new Error("This browser cannot go back.");
        return (await session.back()) ?? null;
      }
      if (call.op === "url") return session.url();
      if (call.op === "press") {
        if (!KEYS.has(call.key)) throw new Error(`press takes one of: ${[...KEYS].join(", ")}.`);
        await session.press(call.key);
        return null;
      }
      if (call.op === "scroll") {
        const amount = Math.min(Math.max(50, Math.round(call.amount || 600)), 3000);
        await session.scroll(call.direction, amount);
        return null;
      }
      if (call.op === "waitFor") {
        if (!session.waitFor) throw new Error("This browser cannot wait.");
        const seconds = Math.min(Math.max(1, call.seconds ?? (call.text ? 10 : 2)), 30);
        return session.waitFor({
          ...(call.text ? { text: call.text } : {}),
          gone: call.gone,
          timeoutMs: seconds * 1000,
        });
      }
      if (call.op === "tabs") {
        if (!session.tabs) return [{ url: session.url(), current: true }];
        return session.tabs();
      }
      if (call.op === "switchTab") {
        if (!session.switchTab) throw new Error("This browser has only one tab.");
        otherTab = true;
        return session.switchTab(call.index - 1);
      }
      if (call.op === "closeTab") {
        if (!session.closeTabAt) throw new Error("This browser has only one tab.");
        otherTab = true;
        await session.closeTabAt(call.index - 1);
        return null;
      }
      if (call.op === "screenshot") {
        if (shots.length >= MAX_SCREENSHOTS) {
          throw new Error(`At most ${MAX_SCREENSHOTS} screenshots per script.`);
        }
        const shot = await session.screenshot(call.labels ? { labels: true } : undefined);
        shots.push(shot);
        return {
          captured: true,
          ...(shot.labeled === undefined ? {} : { labeled: shot.labeled }),
        };
      }
      if (call.op === "cdp") {
        if (!session.cdp) throw new Error("This browser does not support raw CDP.");
        return session.cdp(call.method, call.params);
      }
      if (call.op === "snapshot") {
        if (call.ref) assertRefShape(call.ref);
        const tree = await session.snapshot(
          call.ref ?? undefined,
          call.interactive ? { interactive: true } : undefined,
        );
        if (!call.ref && !call.interactive) turn.remember(tree);
        if (call.query) {
          const found = filterSnapshot(tree, call.query);
          if (found.matches === 0) return `No line matches "${call.query}".`;
          const window = pageWindow(found.text, call.offset, READ_LIMIT, "");
          return `${found.matches} matching line${found.matches === 1 ? "" : "s"}:\n${window.text}`;
        }
        return pageWindow(
          tree,
          call.offset,
          READ_LIMIT,
          ", or pass query, ref, or interactive: true",
          "page.snapshot()",
        ).text;
      }
      if (call.op === "readText") {
        if (!session.text)
          throw new Error("This browser cannot read page text; use page.snapshot().");
        if (call.ref) assertRefShape(call.ref);
        const text = await session.text(call.ref ?? undefined);
        if (!text) return "The page has no visible text.";
        return pageWindow(text, call.offset, READ_LIMIT, "", "page.readText()").text;
      }
      if (!session.locate) throw new Error("This browser cannot run scripts.");
      const result = await session.locate(call.target, call.action);
      if (
        call.action.do === "click" &&
        result &&
        typeof result === "object" &&
        "newTab" in result &&
        (result as { newTab?: boolean }).newTab
      ) {
        otherTab = true;
      }
      return result === undefined ? null : result;
    };

    return page.read(api, async (turn) => {
      const { CodemodeSandbox } = await import("@earendil-works/pi-codemode");
      const log: string[] = [];
      const sandbox = new CodemodeSandbox({
        timeoutMs: RUN_TIMEOUT_MS,
        memoryLimitBytes: 64 * 1024 * 1024,
        globals: [
          {
            name: "__browser",
            execute: async (args) => {
              const call = args as Call;
              if (log.length >= MAX_PAGE_CALLS) {
                throw new Error(`A script may make ${MAX_PAGE_CALLS} page calls; split the task.`);
              }
              const step = shown(call);
              try {
                const value = await perform(turn, call);
                log.push(`ok ${step}`);
                return value;
              } catch (error) {
                log.push(`failed ${step}`);
                throw error;
              }
            },
          },
        ],
      });
      let result;
      try {
        result = await sandbox.execute(`${PRELUDE}\n${code}`);
      } finally {
        await sandbox.close();
      }
      const printed = result.output
        .flatMap((item) => (item.type === "text" ? [item.text] : []))
        .join("\n");
      const parts: string[] = [];
      if (result.ok) {
        if (result.value !== undefined) {
          const formatted =
            typeof result.value === "string"
              ? cap(result.value, RETURN_TEXT_LIMIT)
              : cap(JSON.stringify(result.value), VALUE_LIMIT);
          parts.push(`Script returned: ${formatted}`);
        } else if (shots.length === 0 && !printed) {
          parts.push("Script returned: done");
        }
      } else {
        const tail = log.slice(-LOG_LIMIT);
        parts.push(
          `Script failed (${result.error.kind}): ${result.error.message}`,
          `${log.length} page call${log.length === 1 ? "" : "s"} made${log.length > tail.length ? `, last ${tail.length}` : ""}:`,
          ...tail,
        );
      }
      if (printed) parts.push(`Printed:\n${cap(printed, VALUE_LIMIT)}`);
      if (shots.length > 0 && parts.length === 0) {
        const last = shots[shots.length - 1]!;
        parts.push(
          last.labeled === undefined
            ? "Screenshot captured as an attachment."
            : `Screenshot captured as an attachment, ${last.labeled} control${last.labeled === 1 ? "" : "s"} labeled with refs.`,
        );
      }
      const diff = mutated || !result.ok ? await turn.changes({ otherTab }) : "";
      const text = parts.join("\n") + diff + turn.sharedNote;
      const images = shots.map((shot) => ({
        type: "image" as const,
        data: shot.data,
        mimeType: "image/jpeg" as const,
      }));
      const output = [{ type: "text" as const, text }, ...images];
      const details = shots.length > 0 ? { screenshot: true } : undefined;
      return result.ok
        ? { output, ...(details ? { details } : {}) }
        : { output, isError: true, ...(details ? { details } : {}) };
    });
  };

  return tool({
    name: "browser_run",
    intent: true,
    label: "Used the browser",
    askLabel: "use the browser",
    summary: "Drive the browser with a short Playwright-style script.",
    description:
      "Drive the bot's browser by running a short JavaScript script. For plain reading, prefer web_fetch; " +
      "use this for interactive pages, sign-ins, or scripts. Batch multiple steps in one call.\n" +
      "`page`: goto(url), goBack(), url(), snapshot({ref, query, offset, interactive}), readText({ref, offset}), " +
      "scroll(dir, px), waitFor({text, gone, seconds}), tabs(), switchTab(n), closeTab(n), screenshot({labels}), " +
      "cdp(method, params), keyboard.press(key), ref('e12'), getByRole(role, {name, exact}), getByText(text), " +
      "getByLabel(text), getByPlaceholder(text), locator(css).\n" +
      "Locators: click(), fill(v), selectOption(v), check(), uncheck(), innerText(), count(), " +
      "waitFor({state, timeout}), nth(i), first(), last(), and nested getBy*/locator.\n" +
      "`store`: get(k), set(k, v), delete(k), keys() — persists JSON across calls in this chat.\n" +
      "Await every call; `return` a value or console.log. Mutations automatically return what changed on the page. " +
      `Limits: ${RUN_TIMEOUT_MS / 1000}s, ${MAX_PAGE_CALLS} calls. Never fill or read secrets here: use browser_fill_secret, browser_save_secret or browser_handoff.`,
    parameters: Type.Object({
      code: Type.String({ minLength: 1, maxLength: 8_000 }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      try {
        return await run(api, args.code);
      } catch (error) {
        return fail(describeBrowserError(error));
      }
    },
  });
}
