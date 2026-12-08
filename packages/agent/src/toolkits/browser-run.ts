import type { ToolExecutionResult } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { tool } from "../toolkit";
import {
  checkNavigableUrl,
  filterSnapshot,
  type BrowserSession,
  type LocatorAction,
  type LocatorTarget,
} from "@tiny-agents/sandbox/browser";
import type { BrowserPage, PageTurn } from "./browser-page";

const RUN_TIMEOUT_MS = 60_000;
const MAX_PAGE_CALLS = 50;
const VALUE_LIMIT = 4_000;
const LOG_LIMIT = 20;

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
  snapshot: (o = {}) => __browser({ op: "snapshot", query: o.query ?? null }),
};
`;

type Call =
  | { op: "goto"; url: string }
  | { op: "back" }
  | { op: "url" }
  | { op: "press"; key: string }
  | { op: "snapshot"; query: string | null }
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
  if (call.op !== "locate") return call.op;
  const { target, action } = call;
  const what = JSON.stringify(
    Object.fromEntries(Object.entries(target).filter(([k]) => k !== "within")),
  );
  return `${action.do} ${what}${target.within ? " (within)" : ""}`;
}

function cap(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}… (${text.length} chars)` : text;
}

export function createBrowserRunTool(page: BrowserPage) {
  const perform = async (session: BrowserSession, call: Call): Promise<unknown> => {
    if (call.op === "goto") {
      const result = await session.navigate(checkNavigableUrl(call.url, page.exemptHosts).href);
      return { url: result.url, status: result.status };
    }
    if (call.op === "back") {
      if (!session.back) throw new Error("This browser cannot go back.");
      return (await session.back())?.url ?? null;
    }
    if (call.op === "url") return session.url();
    if (call.op === "press") {
      if (!KEYS.has(call.key)) throw new Error(`press takes one of: ${[...KEYS].join(", ")}.`);
      await session.press(call.key);
      return null;
    }
    if (call.op === "snapshot") {
      const tree = await session.snapshot();
      return cap(call.query ? filterSnapshot(tree, call.query).text : tree, 20_000);
    }
    if (!session.locate) throw new Error("This browser cannot run scripts.");
    const result = await session.locate(call.target, call.action);
    return result === undefined ? null : result;
  };

  const run = async (turn: PageTurn, code: string): Promise<ToolExecutionResult> => {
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
              const value = await perform(turn.session, call);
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
      const value =
        result.value === undefined ? "done" : cap(JSON.stringify(result.value), VALUE_LIMIT);
      parts.push(`Script returned: ${value}`);
    } else {
      const tail = log.slice(-LOG_LIMIT);
      parts.push(
        `Script failed (${result.error.kind}): ${result.error.message}`,
        `${log.length} page call${log.length === 1 ? "" : "s"} made${log.length > tail.length ? `, last ${tail.length}` : ""}:`,
        ...tail,
      );
    }
    if (printed) parts.push(`Printed:\n${cap(printed, VALUE_LIMIT)}`);
    const text = parts.join("\n") + (await turn.changes());
    return result.ok
      ? { output: [{ type: "text", text }] }
      : { output: [{ type: "text", text }], isError: true };
  };

  return tool({
    name: "browser_run",
    label: "Ran a browser script",
    askLabel: "run a browser script",
    summary: "Run a short Playwright-style script on the page.",
    description:
      "Run a short JavaScript script against the current page, Playwright style, instead of many " +
      "single clicks. Use it when you know the steps (fill a form, page through results, collect a list). " +
      "`page` has: goto(url), goBack(), url(), ref('e12'), getByRole(role, {name, exact}), getByText(text), " +
      "getByLabel(text), getByPlaceholder(text), locator(css), keyboard.press(key), snapshot({query}). " +
      "A locator has: click(), fill(v), selectOption(v), check(), uncheck(), innerText(), count(), " +
      "waitFor({state, timeout}), nth(i), first(), last(), and the getBy* methods to search inside it. " +
      "Await every call. `return` a small JSON value; console.log prints. No fetch, timers or modules. " +
      `Limits: ${RUN_TIMEOUT_MS / 1000} s, ${MAX_PAGE_CALLS} page calls. Returns the value and what changed on the page; ` +
      "on failure, the page calls made so far. Never fill credentials here: use browser_fill_secret.",
    parameters: Type.Object({
      code: Type.String({ minLength: 1, maxLength: 8_000 }),
    }),
    replay: "unsafe",
    execute: async (args, api) => page.act(api, (turn) => run(turn, args.code)),
  });
}
