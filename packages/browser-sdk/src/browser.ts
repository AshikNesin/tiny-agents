import type { SecretCapture, SecretFill } from "./fill";
import type { SecretValue } from "./secret";
import type { LocatorAction, LocatorTarget } from "./locate";
import type { BrowserSession, BrowserVnc } from "./session";

export type BrowserLive =
  | { kind: "vnc"; view: BrowserVnc }
  | { kind: "url"; url(): Promise<string> };

export interface BrowserTab {
  url: string;
  title?: string;
  current: boolean;
}

export interface Browser {
  readonly live: BrowserLive | undefined;
  url(): string;
  goto(url: string): Promise<{ url: string; status: number | null; title?: string }>;
  back(): Promise<{ url: string; title?: string } | null>;
  snapshot(scope?: string, options?: { interactive?: boolean }): Promise<string>;
  text(scope?: string): Promise<string>;
  waitFor(wait: { text?: string; gone?: boolean; timeoutMs?: number }): Promise<boolean>;
  click(ref: string): Promise<{ url: string; newTab?: boolean }>;
  locate(target: LocatorTarget, action: LocatorAction | { do: "click" }): Promise<unknown>;
  type(ref: string, text: string): Promise<{ url: string }>;
  press(key: string): Promise<void>;
  scroll(direction: "up" | "down", amount?: number): Promise<void>;
  screenshot(options?: { labels?: boolean }): Promise<{ data: string; labeled?: number }>;
  cdp(method: string, params?: Record<string, unknown>): Promise<unknown>;
  origin(): Promise<string>;
  fillSecret(fill: SecretFill): Promise<{ filled: string[] }>;
  captureSecret(capture: SecretCapture): Promise<{ value: SecretValue; origin: string }>;
  tabs: {
    list(): Promise<BrowserTab[]>;
    switch(index: number): Promise<{ url: string; title?: string }>;
    close(index: number): Promise<void>;
  };
  onDisconnect(listener: () => void): void;
  close(): Promise<void>;
}

const DEFAULT_WAIT_MS = 10_000;

function needs<T>(method: T | undefined, name: string): T {
  if (method === undefined) throw new Error(`This browser cannot ${name}.`);
  return method;
}

export function browserOf(
  session: BrowserSession,
  live: BrowserLive | undefined,
  afterClose?: () => Promise<void>,
): Browser {
  let closing: Promise<void> | undefined;
  return {
    live,
    url: () => session.url(),
    goto: (url) => session.navigate(url),
    back: () => needs(session.back, "go back").call(session),
    snapshot: (scope, options) => session.snapshot(scope, options),
    text: (scope) => needs(session.text, "read text").call(session, scope),
    waitFor: (wait) =>
      needs(session.waitFor, "wait").call(session, {
        ...wait,
        timeoutMs: wait.timeoutMs ?? DEFAULT_WAIT_MS,
      }),
    click: (ref) => session.click(ref),
    locate: (target, action) =>
      needs(session.locate, "find by role or text").call(session, target, action),
    type: (ref, text) => session.type(ref, text),
    press: (key) => session.press(key),
    scroll: (direction, amount = 3) => session.scroll(direction, amount),
    screenshot: (options) => session.screenshot(options),
    cdp: (method, params) => needs(session.cdp, "send CDP commands").call(session, method, params),
    origin: () => needs(session.origin, "read its origin").call(session),
    fillSecret: (fill) => needs(session.fillSecret, "fill secrets").call(session, fill),
    captureSecret: (capture) =>
      needs(session.captureSecret, "capture secrets").call(session, capture),
    tabs: {
      list: () => needs(session.tabs, "list tabs").call(session),
      switch: (index) => needs(session.switchTab, "switch tabs").call(session, index),
      close: (index) => needs(session.closeTabAt, "close tabs").call(session, index),
    },
    onDisconnect: (listener) =>
      needs(session.onDisconnect, "report a disconnect").call(session, listener),
    close: () => {
      closing ??= session.close().finally(() => afterClose?.());
      return closing;
    },
  };
}
