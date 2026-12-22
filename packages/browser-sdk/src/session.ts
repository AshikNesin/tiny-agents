import type { SiteLogin } from "./site-login";
import type { Duplex } from "node:stream";
import type { SecretCapture, SecretFill } from "./fill";
import type { SecretValue } from "./secret";
import type { LocatorAction, LocatorTarget } from "./locate";

export type BrowserPhase = "installing" | "starting";

export interface OpenBrowserOptions {
  viewportWidth: number;
  viewportHeight: number;
  allowedPrivateHosts?: string;
  scale?: number;
  onPhase?: (phase: BrowserPhase) => void;
}

export interface BrowserVnc {
  scale: number;
  openStream(): Promise<Duplex>;
  resize(width: number, height: number): Promise<void>;
}

export interface BrowserSession {
  vnc?: BrowserVnc;
  adoptActiveTab?(): Promise<void>;
  openTab?(): Promise<BrowserSession>;
  release?(): void;
  focus?(): Promise<void>;
  onDisconnect?(listener: () => void): void;
  url(): string;
  navigate(url: string): Promise<{ url: string; status: number | null; title?: string }>;
  back?(): Promise<{ url: string; title?: string } | null>;
  snapshot(scope?: string, options?: { interactive?: boolean }): Promise<string>;
  text?(scope?: string): Promise<string>;
  waitFor?(wait: { text?: string; gone?: boolean; timeoutMs: number }): Promise<boolean>;
  origin?(): Promise<string>;
  refOrigin?(ref: string): Promise<string>;
  fillSecret?(fill: SecretFill): Promise<{ filled: string[] }>;
  captureSecret?(capture: SecretCapture): Promise<{ value: SecretValue; origin: string }>;
  click(ref: string): Promise<{ url: string; newTab?: boolean }>;
  locate?(target: LocatorTarget, action: LocatorAction | { do: "click" }): Promise<unknown>;
  tabs?(): Promise<{ url: string; title?: string; current: boolean }[]>;
  switchTab?(index: number): Promise<{ url: string; title?: string }>;
  closeTabAt?(index: number): Promise<void>;
  type(ref: string, text: string): Promise<{ url: string }>;
  press(key: string): Promise<void>;
  scroll(direction: "up" | "down", amount: number): Promise<void>;
  hideCue?(): Promise<void>;
  screenshot(options?: { labels?: boolean }): Promise<{ data: string; labeled?: number }>;
  cdp?(method: string, params?: Record<string, unknown>): Promise<unknown>;
  replaceLogin?(login: SiteLogin): Promise<void>;
  restoreLogin?(login: SiteLogin): Promise<void>;
  close(): Promise<void>;
}

export interface BrowserTransport {
  (profile: string, open: OpenBrowserOptions): Promise<BrowserSession>;
  wipe?(profile: string): Promise<void>;
  takeover?(profile: string, reason: string | undefined): void;
}

export function browserProfileName(profile: string): string {
  if (!/^[\w-]{1,64}$/.test(profile)) throw new Error(`Invalid browser profile "${profile}".`);
  return profile;
}
