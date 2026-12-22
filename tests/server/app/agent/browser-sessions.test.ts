import { describe, expect, it, onTestFinished } from "vite-plus/test";
import {
  createBrowserSessions,
  type BrowserClock,
} from "../../../../packages/sandbox/src/browser-sessions";
import type {
  BrowserSession,
  BrowserTransport,
} from "../../../../packages/browser-sdk/src/session";

const TARGET = { profile: "p1", tab: "t1" };

function fakeClock() {
  let now = 1_000_000;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  let seq = 0;
  const clock: BrowserClock = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (handle) => void timers.delete(handle as number),
    setInterval: (fn, ms) => {
      const id = ++seq;
      timers.set(id, { at: now + ms, fn, every: ms });
      return id;
    },
    clearInterval: (handle) => void timers.delete(handle as number),
  };
  return {
    clock,
    pending: () => timers.size,
    advance(ms: number) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.at > now) continue;
        if (timer.every) timer.at = now + timer.every;
        else timers.delete(id);
        timer.fn();
      }
    },
  };
}

function fakeTransport(options: { gate?: Promise<void> } = {}) {
  const log: string[] = [];
  let dials = 0;
  const open = async () => {
    dials += 1;
    if (options.gate) await options.gate;
    const session: BrowserSession = {
      url: () => "about:blank",
      navigate: async (url) => ({ url, status: 200 }),
      snapshot: async () => "",
      click: async () => ({ url: "about:blank" }),
      type: async () => ({ url: "about:blank" }),
      press: async () => {},
      scroll: async () => {},
      screenshot: async () => ({ data: "" }),
      close: async () => {
        log.push("close");
      },
    };
    return session;
  };
  const transport: BrowserTransport = Object.assign(open, {
    wipe: async (profile: string) => {
      log.push(`wipe ${profile}`);
    },
  });
  return {
    transport,
    log,
    get dials() {
      return dials;
    },
  };
}

describe("browser sessions", () => {
  it("never launches a browser to peek", async () => {
    const fake = fakeTransport();
    const sessions = createBrowserSessions({
      transport: fake.transport,
    });
    expect(sessions.peek(TARGET)).toBeUndefined();
    expect(sessions.get(TARGET)).toBeUndefined();
    expect(fake.dials).toBe(0);
    await sessions.acquire(TARGET);
    expect(sessions.peek(TARGET)?.session).toBeDefined();
    expect(fake.dials).toBe(1);
    await sessions.closeAll();
  });

  it("a close during an open closes (and wipes) the browser once it arrives, never showing it live", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fake = fakeTransport({ gate });
    const sessions = createBrowserSessions({
      transport: fake.transport,
    });

    const opening = sessions.start(TARGET);
    expect(sessions.openState(TARGET)).toEqual({ opening: true, phase: "starting" });
    const closing = sessions.close(TARGET, { wipeProfile: true });
    release();
    await expect(opening).rejects.toThrow("closed while it was opening");
    await closing;

    expect(sessions.get(TARGET)).toBeUndefined();
    expect(fake.log).toEqual(["close", "wipe p1"]);
    expect(sessions.openState(TARGET)).toEqual({ opening: false, error: undefined });
    await sessions.acquire(TARGET);
    expect(sessions.get(TARGET)).toBeDefined();
    expect(fake.dials).toBe(2);
    await sessions.closeAll();
  });

  it("wipes a profile no browser has open through the transport, which owns where it lives", async () => {
    const fake = fakeTransport();
    const sessions = createBrowserSessions({ transport: fake.transport });
    await sessions.acquire(TARGET);
    await sessions.close(TARGET);

    await sessions.close(TARGET, { wipeProfile: true });

    expect(fake.log).toEqual(["close", "wipe p1"]);
  });

  it("hands the transport a profile name and refuses a path before dialing", async () => {
    const opened: string[] = [];
    const transport: BrowserTransport = async (profile, open) => {
      opened.push(profile);
      return fakeTransport().transport(profile, open);
    };
    const sessions = createBrowserSessions({ transport });

    await sessions.acquire(TARGET);
    await expect(
      sessions.acquire({ profile: "/data/browser-profiles/p2", tab: "t2" }),
    ).rejects.toThrow('Invalid browser profile "/data/browser-profiles/p2".');

    expect(opened).toEqual(["p1"]);
    await sessions.closeAll();
  });

  it("an open that starts during a wiping close waits for the wipe, then opens fresh", async () => {
    const fake = fakeTransport();
    const sessions = createBrowserSessions({ transport: fake.transport });
    await sessions.acquire(TARGET);

    const closing = sessions.close(TARGET, { wipeProfile: true });
    const reopened = sessions.acquire(TARGET);
    await Promise.all([closing, reopened]);

    expect(sessions.get(TARGET)).toBeDefined();
    expect(fake.log).toEqual(["close", "wipe p1"]);
    expect(fake.dials).toBe(2);
    await sessions.closeAll();
  });

  it("a failed wipe of the transport's copy fails the close, and a close clears the last open error", async () => {
    const failing: BrowserTransport = Object.assign(
      async (): Promise<BrowserSession> => {
        throw new Error("no display");
      },
      {
        wipe: async () => {
          throw new Error("VM unreachable");
        },
      },
    );
    const sessions = createBrowserSessions({ transport: failing });
    await expect(sessions.acquire(TARGET)).rejects.toThrow("no display");
    expect(sessions.openState(TARGET)).toEqual({
      opening: false,
      error: expect.stringMatching(/no display/),
    });

    await expect(sessions.close(TARGET, { wipeProfile: true })).rejects.toThrow("VM unreachable");

    expect(sessions.openState(TARGET)).toEqual({ opening: false });
  });

  it("sweeps idle browsers on the clock, and never one the owner drives", async () => {
    const { clock, advance } = fakeClock();
    const fake = fakeTransport();
    const sessions = createBrowserSessions({
      transport: fake.transport,
      idleMinutes: 1,
      clock,
    });
    await sessions.acquire(TARGET);
    await sessions.acquire({ profile: "p2", tab: "t2" });
    await sessions.setDriver({ profile: "p2", tab: "t2" }, "human");

    advance(30_000);
    expect(sessions.profiles().sort()).toEqual(["p1", "p2"]);
    advance(60_000);
    expect(sessions.profiles()).toEqual(["p2"]);
    expect(fake.log).toEqual(["close"]);
    await sessions.closeAll();
  });

  it("an action waits for the owner's hand-back and wakes at once, bounded by the clock", async () => {
    const { clock, advance, pending } = fakeClock();
    const fake = fakeTransport();
    const sessions = createBrowserSessions({
      transport: fake.transport,
      humanDriverWaitMs: 5_000,
      clock,
    });
    await sessions.acquire(TARGET);
    await sessions.setDriver(TARGET, "human");

    let done = false;
    const waiting = sessions.actionTurn(TARGET).then(() => {
      done = true;
    });
    await new Promise((r) => setTimeout(r, 10));
    expect(done).toBe(false);
    const timersWhileWaiting = pending();
    await sessions.setDriver(TARGET, "agent");
    await waiting;
    expect(done).toBe(true);
    expect(pending()).toBe(timersWhileWaiting - 1);

    await sessions.setDriver(TARGET, "human");
    const timedOut = sessions.actionTurn(TARGET);
    await new Promise((r) => setTimeout(r, 10));
    advance(5_000);
    await expect(timedOut).rejects.toThrow("owner is driving the browser");
    await sessions.closeAll();
  });

  it("closeAll cancels opens in flight and stops the sweep", async () => {
    const { clock, pending } = fakeClock();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fake = fakeTransport({ gate });
    const sessions = createBrowserSessions({
      transport: fake.transport,
      clock,
    });
    const opening = sessions.acquire(TARGET);
    expect(pending()).toBe(1);
    const closing = sessions.closeAll();
    release();
    await expect(opening).rejects.toThrow("closed while it was opening");
    await closing;
    expect(sessions.get(TARGET)).toBeUndefined();
    expect(fake.log).toEqual(["close"]);
    expect(pending()).toBe(0);
  });
});

describe("a browser closed for being idle", () => {
  function slowToClose() {
    const { clock, advance } = fakeClock();
    const closed = Promise.withResolvers<void>();
    onTestFinished(() => closed.resolve());
    const log: string[] = [];
    const fake = fakeTransport();
    const transport: BrowserTransport = Object.assign(
      async (...args: Parameters<BrowserTransport>) => {
        log.push("open");
        const session = await fake.transport(...args);
        return {
          ...session,
          close: async () => {
            await closed.promise;
            log.push("closed");
          },
        };
      },
      { wipe: async () => void log.push("wipe") },
    );
    const sessions = createBrowserSessions({ transport, clock, idleMinutes: 10 });
    return { sessions, log, goIdle: () => advance(11 * 60_000), endClose: () => closed.resolve() };
  }

  it("is gone before its profile opens again", async () => {
    const { sessions, log, goIdle, endClose } = slowToClose();
    await sessions.acquire(TARGET);
    goIdle();
    const again = sessions.acquire(TARGET);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(log).toEqual(["open"]);
    endClose();
    await again;
    expect(log).toEqual(["open", "closed", "open"]);
  });

  it("is gone before its profile is wiped, and before the profile opens after that", async () => {
    const { sessions, log, goIdle, endClose } = slowToClose();
    await sessions.acquire(TARGET);
    goIdle();
    const wiped = sessions.close(TARGET, { wipeProfile: true });
    const again = sessions.acquire(TARGET);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(log).toEqual(["open"]);
    endClose();
    await Promise.all([wiped, again]);
    expect(log).toEqual(["open", "closed", "wipe", "open"]);
  });
});
