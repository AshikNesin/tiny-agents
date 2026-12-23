import { execFile } from "node:child_process";
import { existsSync, lstatSync, readlinkSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { BrowserContext, Page } from "playwright-core";
import { parseExemptHosts } from "./guard";
import { alreadyClosed } from "./failures";
import { PROXY_BYPASS_FLAG, startEgressProxy } from "./egress-proxy";
import type { BrowserSession, OpenBrowserOptions } from "./session";
import { navigationGuard, type ResolveHost } from "./navigation-guard";
import { pageSession } from "./page-session";

export interface ChromiumLaunchOptions {
  executablePath?: string;
  args?: string[];
  locale?: string;
  timezone?: string;
  resolveHost?: ResolveHost;
}

const VM_HEADLESS_SHELL = "/headless-shell/headless-shell";
const DEBIAN_CHROMIUM = "/usr/bin/chromium";
const SYSTEM_BROWSERS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  linux: [
    VM_HEADLESS_SHELL,
    DEBIAN_CHROMIUM,
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/brave-browser",
    "/usr/bin/microsoft-edge",
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  ],
};
const PROFILE_LOCKS = ["SingletonLock", "SingletonSocket", "SingletonCookie"] as const;

const userAgents = new Map<string, Promise<string>>();

function personUserAgent(executable: string): Promise<string> {
  let userAgent = userAgents.get(executable);
  if (!userAgent) {
    userAgent = readUserAgent(executable).catch((error: unknown) => {
      userAgents.delete(executable);
      throw error;
    });
    userAgents.set(executable, userAgent);
  }
  return userAgent;
}

async function readUserAgent(executable: string): Promise<string> {
  const cannotRead = (reason: unknown) =>
    new Error(
      `Could not read the version of ${executable}, so the browser would announce itself as HeadlessChrome: ${String(reason)}`,
    );
  const { stdout } = await promisify(execFile)(executable, ["--version"], {
    timeout: 30_000,
  }).catch((error: unknown) => {
    throw cannotRead(error instanceof Error ? error.message : error);
  });
  const major = /(\d+)\.\d+\.\d+\.\d+/.exec(stdout)?.[1];
  if (!major) throw cannotRead(`no version in "${stdout.trim()}"`);
  const platform =
    process.platform === "darwin"
      ? "Macintosh; Intel Mac OS X 10_15_7"
      : process.platform === "win32"
        ? "Windows NT 10.0; Win64; x64"
        : "X11; Linux x86_64";
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function resolveExecutable(explicit?: string): string | undefined {
  if (explicit) return explicit;
  for (const candidate of SYSTEM_BROWSERS[process.platform] ?? [
    VM_HEADLESS_SHELL,
    DEBIAN_CHROMIUM,
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function clearStaleProfileLocks(profileDir: string): void {
  const lockPath = join(profileDir, "SingletonLock");
  try {
    const stat = lstatSync(lockPath);
    if (stat.isSymbolicLink()) {
      const target = readlinkSync(lockPath);
      const pid = Number(/-(\d+)$/.exec(target)?.[1]);
      if (Number.isInteger(pid) && pid > 0 && isPidAlive(pid)) return;
    }
  } catch {
    return;
  }
  for (const name of PROFILE_LOCKS) {
    rmSync(join(profileDir, name), { force: true });
  }
}

export async function loadChromium() {
  return (await import("playwright-core")).chromium;
}

export async function launchChromium(
  profileDir: string,
  open: OpenBrowserOptions,
  options: ChromiumLaunchOptions = {},
): Promise<BrowserSession> {
  const executablePath = resolveExecutable(options.executablePath);
  const chromium = await loadChromium();
  const userAgent = await personUserAgent(executablePath ?? chromium.executablePath());
  clearStaleProfileLocks(profileDir);
  const resolveHost = options.resolveHost ? { resolveHost: options.resolveHost } : {};
  const proxy = await startEgressProxy({
    exempt: parseExemptHosts(open.allowedPrivateHosts),
    ...resolveHost,
  });
  let context: BrowserContext;
  try {
    context = await chromium.launchPersistentContext(profileDir, {
      headless: true,
      ...(executablePath ? { executablePath } : { channel: "chromium" as const }),
      viewport: { width: open.viewportWidth, height: open.viewportHeight },
      ignoreDefaultArgs: ["--enable-automation"],
      args: [
        "--disable-blink-features=AutomationControlled",
        `--proxy-server=${proxy.url}`,
        PROXY_BYPASS_FLAG,
        ...(options.args ?? []),
      ],
      userAgent,
      ...(options.locale ? { locale: options.locale } : {}),
      ...(options.timezone ? { timezoneId: options.timezone } : {}),
    });
  } catch (error) {
    await proxy.close();
    throw error;
  }
  context.once("close", () => void proxy.close());
  const page: Page = context.pages()[0] ?? (await context.newPage());
  const browser = context.browser();
  if (!browser) throw new Error("Chromium started without a browser to guard.");
  return pageSession(page, open, {
    guard: await navigationGuard(browser, resolveHost),
    onDisconnect: (listener) => context.once("close", listener),
    close: async () => {
      await context.close().catch(alreadyClosed("closing the browser context"));
      await proxy.close();
    },
  });
}
