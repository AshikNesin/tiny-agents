import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browserOf, type Browser } from "./browser";
import { alreadyClosed } from "./failures";
import { createChromiumTransport, loadChromium, pageSession } from "./local";
import { navigationGuard, type ResolveHost } from "./navigation-guard";
import type { BrowserTransport, OpenBrowserOptions } from "./session";

export interface BrowserViewport {
  width?: number;
  height?: number;
  allowedPrivateHosts?: string;
}

export interface OpenLocalBrowserOptions extends BrowserViewport {
  executablePath?: string;
  args?: string[];
  profileDir?: string;
  locale?: string;
  timezone?: string;
  resolveHost?: ResolveHost;
}

export interface ConnectBrowserOptions extends BrowserViewport {
  cdpUrl: string | (() => Promise<string>);
  headers?: Record<string, string>;
  liveUrl?: () => Promise<string>;
  onClose?: () => Promise<void> | void;
}

export function viewportOf(options: BrowserViewport): OpenBrowserOptions {
  return {
    viewportWidth: options.width ?? 1280,
    viewportHeight: options.height ?? 800,
    ...(options.allowedPrivateHosts ? { allowedPrivateHosts: options.allowedPrivateHosts } : {}),
  };
}

export async function openLocalBrowser(options: OpenLocalBrowserOptions = {}): Promise<Browser> {
  const transport = createChromiumTransport({
    ...(options.executablePath ? { executablePath: options.executablePath } : {}),
    ...(options.args ? { args: options.args } : {}),
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.timezone ? { timezone: options.timezone } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
  });
  const temporary = options.profileDir
    ? undefined
    : await mkdtemp(join(tmpdir(), "tiny-agents-browser-"));
  const removeTemporary = async () => {
    if (temporary) await rm(temporary, { recursive: true, force: true });
  };
  try {
    const session = await transport(options.profileDir ?? temporary!, viewportOf(options));
    return browserOf(session, undefined, removeTemporary);
  } catch (error) {
    await removeTemporary();
    throw error;
  }
}

export interface CdpTransportOptions {
  cdpUrl: string | (() => Promise<string>);
  headers?: Record<string, string>;
}

export function createCdpTransport(options: CdpTransportOptions): BrowserTransport {
  return async (_profileDir, open) => {
    const url = typeof options.cdpUrl === "string" ? options.cdpUrl : await options.cdpUrl();
    const chromium = await loadChromium();
    const browser = await chromium.connectOverCDP(url, {
      ...(options.headers ? { headers: options.headers } : {}),
    });
    try {
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const page = context.pages()[0] ?? (await context.newPage());
      await page.setViewportSize({ width: open.viewportWidth, height: open.viewportHeight });
      return pageSession(page, open, {
        guard: await navigationGuard(browser, { resolveHost: null }),
        onDisconnect: (listener) => {
          if (browser.isConnected()) browser.once("disconnected", listener);
          else setTimeout(listener, 0);
        },
        close: async () => {
          await browser.close().catch(alreadyClosed("disconnecting from the browser"));
        },
      });
    } catch (error) {
      await browser.close().catch(alreadyClosed("disconnecting from the browser"));
      throw error;
    }
  };
}

export async function connectBrowser(options: ConnectBrowserOptions): Promise<Browser> {
  const released = async () => {
    await options.onClose?.();
  };
  let session;
  try {
    session = await createCdpTransport(options)("", viewportOf(options));
  } catch (error) {
    await released();
    throw error;
  }
  const live = options.liveUrl ? { kind: "url" as const, url: options.liveUrl } : undefined;
  return browserOf(session, live, released);
}
