import {
  browserProfileName,
  parseExemptHosts,
  type BrowserSession,
  type BrowserTransport,
  type SecretFill,
} from "@tiny-agents/browser-sdk";
import { survived } from "@tiny-agents/sandbox-sdk/ssh";
import {
  createLiveSessions,
  realClock,
  type LiveClock,
  type LiveEntry,
  type LiveOpenState,
} from "./live-sessions";
import { errorText } from "@tiny-agents/std";

export interface BrowserTarget {
  profile: string;
  tab: string;
}

export function conversationBrowserTarget(conversationId: number): BrowserTarget {
  return { profile: String(conversationId), tab: String(conversationId) };
}

export type BrowserDriver = "agent" | "human";

interface LiveBrowserSession extends LiveEntry {
  session: BrowserSession;
  tabs: Map<string, BrowserSession>;
  profile: string;
  driver: BrowserDriver;
  front?: string;
  takeover?: { reason: string; since: number };
}

export interface LiveBrowserTab {
  browser: LiveBrowserSession;
  session: BrowserSession;
}

export type BrowserClock = LiveClock;

export interface BrowserSessionsOptions {
  transport: BrowserTransport;
  prepare?(profile: string, session: BrowserSession): Promise<void>;
  idleMinutes?: number;
  allowedPrivateHosts?: string;
  viewportWidth?: number;
  viewportHeight?: number;
  humanDriverWaitMs?: number;
  scale?: number;
  clock?: BrowserClock;
}

type BrowserOpenState = LiveOpenState;

export interface BrowserSessions {
  readonly exemptHosts: ReadonlySet<string>;
  acquire(target: BrowserTarget): Promise<LiveBrowserTab>;
  peek(target: BrowserTarget): LiveBrowserTab | undefined;
  start(target: BrowserTarget): Promise<LiveBrowserTab>;
  openState(target: BrowserTarget): BrowserOpenState;
  get(target: BrowserTarget): LiveBrowserSession | undefined;
  profiles(): string[];
  readTurn(target: BrowserTarget): Promise<LiveBrowserTab>;
  actionTurn(target: BrowserTarget): Promise<LiveBrowserTab>;
  setDriver(target: BrowserTarget, driver: BrowserDriver): Promise<void>;
  ownerInput(profile: string): void;
  ownerTouch(profile: string): void;
  requestTakeover(
    target: BrowserTarget,
    reason: string,
    ms: number,
  ): Promise<"released" | "timeout">;
  close(target: BrowserTarget, options?: { wipeProfile?: boolean }): Promise<void>;
  closeTab(target: BrowserTarget): Promise<void>;
  closeAll(): Promise<void>;
  fillSecret(target: BrowserTarget, fill: SecretFill): Promise<{ filled: string[] }>;
  tabOrigin(target: BrowserTarget): Promise<string | undefined>;
}

const managers = new Set<BrowserSessions>();

export function describeBrowserError(error: unknown): string {
  const message = errorText(error);
  if (/Executable doesn't exist|playwright install|browserType\.launch/.test(message)) {
    return (
      "No browser is installed on the server. Set up the sandbox in Settings → Features to " +
      "browse on the sandbox VM, or install Chromium on this server and redeploy: " +
      "set RAILPACK_DEPLOY_APT_PACKAGES=chromium in the build env (Railpack), " +
      "or set BROWSER_EXECUTABLE_PATH to an existing system binary."
    );
  }
  return message;
}

const OWNER_DRIVING =
  "The owner is driving the browser; wait and retry, or continue without the browser.";

export function createBrowserSessions(options: BrowserSessionsOptions): BrowserSessions {
  const clock = options.clock ?? realClock;
  const { transport } = options;
  const exemptHosts = parseExemptHosts(options.allowedPrivateHosts);

  const tabsOpening = new WeakMap<LiveBrowserSession, Map<string, Promise<BrowserSession>>>();

  const live = createLiveSessions<BrowserSession, LiveBrowserSession>({
    clock,
    idleMs: (options.idleMinutes ?? 10) * 60_000,
    humanDriverWaitMs: options.humanDriverWaitMs ?? 10 * 60_000,
    async launch(key, onPhase) {
      const session = await transport(browserProfileName(key), {
        viewportWidth: options.viewportWidth ?? 1280,
        viewportHeight: options.viewportHeight ?? 800,
        allowedPrivateHosts: options.allowedPrivateHosts,
        scale: options.scale === 1 ? 1 : 2,
        onPhase,
      });
      await options
        .prepare?.(key, session)
        .catch(survived(`preparing the browser ${key} for its bots`));
      return session;
    },
    enter: (session, base, profile) => ({ session, tabs: new Map(), profile, ...base }),
    surfaceOf: (entry) => entry.session,
    async wipe(profile) {
      await transport.wipe?.(browserProfileName(profile));
    },
    touchOnOpen: false,
    touchOnHandBack: false,
    openWaitsForClose: true,
    sweepReleases: false,
    wipeCancelledOpen: false,
    closeErrors: "throw",
    closedWhileOpening: "The browser was closed while it was opening.",
    describeOpenError: describeBrowserError,
    ownerDriving: () => new Error(OWNER_DRIVING),
    onRelease: (entry) => {
      if (entry.takeover) transport.takeover?.(entry.profile, undefined);
      entry.takeover = undefined;
    },
    handBackIdle(profile) {
      const entry = live.handBack(profile, false);
      if (!entry) return;
      entry.front = undefined;
      live.release(entry);
    },
  });

  async function tabIn(
    profile: string,
    entry: LiveBrowserSession,
    key: string,
  ): Promise<BrowserSession> {
    const existing = entry.tabs.get(key);
    if (existing) return existing;
    if (entry.tabs.size === 0 || !entry.session.openTab) {
      entry.tabs.set(key, entry.session);
      return entry.session;
    }
    let pending = tabsOpening.get(entry)?.get(key);
    if (!pending) {
      const inFlight = tabsOpening.get(entry) ?? new Map<string, Promise<BrowserSession>>();
      tabsOpening.set(entry, inFlight);
      pending = entry.session
        .openTab()
        .then((tab) => {
          if (live.peek(profile) === entry) entry.tabs.set(key, tab);
          return tab;
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  }

  async function tabOf(entry: LiveBrowserSession, target: BrowserTarget): Promise<LiveBrowserTab> {
    const tab = await tabIn(target.profile, entry, target.tab);
    live.agentTouch(entry);
    return { browser: entry, session: tab };
  }

  async function acquire(target: BrowserTarget): Promise<LiveBrowserTab> {
    const entry = await live.open(target.profile);
    const tab = await tabIn(target.profile, entry, target.tab);
    live.agentTouch(entry);
    return { browser: entry, session: tab };
  }

  async function bringToFront({ browser, session }: LiveBrowserTab, key: string): Promise<void> {
    if (browser.driver === "human" || browser.front === key) return;
    browser.front = key;
    if (browser.tabs.size > 1)
      await session.focus?.().catch(survived(`bringing tab ${key} to the front`));
  }

  const manager: BrowserSessions = {
    exemptHosts,
    acquire,
    peek(target) {
      const entry = live.peek(target.profile);
      const tab = entry?.tabs.get(target.tab);
      return entry && tab ? { browser: entry, session: tab } : undefined;
    },
    async start(target) {
      live.forgetOpenError(target.profile);
      const tab = await acquire(target);
      await bringToFront(tab, target.tab);
      return tab;
    },
    openState: (target) => live.openState(target.profile),
    get: (target) => live.peek(target.profile),
    profiles: () => live.profiles(),
    readTurn: (target) =>
      live.read(target.profile, {
        allowWhileHuman: true,
        pick: (entry) => tabOf(entry, target),
        finish: (tab) => bringToFront(tab, target.tab),
      }),
    actionTurn: (target) =>
      live.act(target.profile, {
        pick: (entry) => tabOf(entry, target),
        finish: (tab) => bringToFront(tab, target.tab),
      }),
    async setDriver(target, driver) {
      if (driver === "human") {
        live.takeOver(target.profile);
        live.ownerInput(target.profile);
        const tabs = [...(live.peek(target.profile)?.tabs.values() ?? [])];
        await Promise.all(tabs.map((tab) => tab.hideCue?.()));
        return;
      }
      const entry = live.handBack(target.profile, false);
      if (!entry) return;
      entry.front = undefined;
      const tab = entry.tabs.get(target.tab);
      if (tab) {
        await tab.adoptActiveTab?.().catch(survived("adopting the tab the owner left open"));
        entry.front = target.tab;
      }
      live.release(entry);
    },
    ownerInput: (profile) => live.ownerInput(profile),
    ownerTouch: (profile) => live.ownerTouch(profile),
    async requestTakeover(target, reason, ms) {
      const { browser: entry } = await acquire(target);
      if (live.peek(target.profile) !== entry) return "released";
      live.takeOver(target.profile);
      entry.takeover = { reason, since: clock.now() };
      transport.takeover?.(target.profile, reason);
      const tabs = [...entry.tabs.values()];
      await Promise.all(tabs.map((tab) => tab.hideCue?.()));
      return (await live.waitForHandBack(entry, ms)) ? "released" : "timeout";
    },
    close: (target, { wipeProfile = false } = {}) =>
      live.close(target.profile, { wipe: wipeProfile }),
    async closeTab(target) {
      const entry = live.peek(target.profile);
      const tab = entry?.tabs.get(target.tab);
      if (!entry || !tab) return;
      entry.tabs.delete(target.tab);
      if (entry.front === target.tab) entry.front = undefined;
      if (entry.tabs.size === 0) {
        await live.dispose(target.profile, entry);
        return;
      }
      if ([...entry.tabs.values()].includes(tab)) return;
      if (tab === entry.session) {
        await tab.navigate("about:blank").catch(survived("blanking the closed tab"));
        tab.release?.();
        return;
      }
      await tab.close().catch(survived(`closing tab ${target.tab}`));
    },
    closeAll: () => live.closeAll(),
    async fillSecret(target, fill) {
      const tab = live.peek(target.profile)?.tabs.get(target.tab);
      if (!tab?.fillSecret) throw new Error("The bot's browser is not open any more.");
      return tab.fillSecret(fill);
    },
    async tabOrigin(target) {
      const tab = live.peek(target.profile)?.tabs.get(target.tab);
      return tab?.origin?.().catch(survived(`reading the origin of tab ${target.tab}`));
    },
  };
  managers.add(manager);
  return manager;
}

export async function closeAllBrowserSessions(): Promise<void> {
  await Promise.allSettled([...managers].map((manager) => manager.closeAll()));
}
