import type { ComputerDesktop, ComputerTransport } from "@tiny-agents/computer-sdk";
import { survived } from "@tiny-agents/sandbox-sdk/ssh";
import type { BrowserClock } from "./browser-sessions";
import {
  createLiveSessions,
  realClock,
  type LiveDriver,
  type LiveEntry,
  type LiveOpenState,
} from "./live-sessions";
import { errorText } from "@tiny-agents/std";

type ComputerDriver = LiveDriver;

export class OwnerDrivingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OwnerDrivingError";
  }
}

export interface LiveComputer extends LiveEntry {
  desktop: ComputerDesktop;
  takeover?: { reason: string; since: number };
}

type ComputerOpenState = LiveOpenState;

export interface ComputerSessionsOptions {
  transport: ComputerTransport;
  width?: number;
  height?: number;
  idleMinutes?: number;
  humanDriverWaitMs?: number;
  clock?: BrowserClock;
}

export interface ComputerSessions {
  readonly width: number;
  readonly height: number;
  acquire(profile: string): Promise<LiveComputer>;
  get(profile: string): LiveComputer | undefined;
  start(profile: string): Promise<LiveComputer>;
  openState(profile: string): ComputerOpenState;
  profiles(): string[];
  readTurn(profile: string): Promise<LiveComputer>;
  actionTurn(profile: string): Promise<LiveComputer>;
  setDriver(profile: string, driver: ComputerDriver): Promise<void>;
  ownerInput(profile: string): void;
  ownerTouch(profile: string): void;
  requestTakeover(profile: string, reason: string, ms: number): Promise<"released" | "timeout">;
  drop(profile: string, desktop: ComputerDesktop): void;
  close(profile: string, options?: { wipe?: boolean }): Promise<void>;
  closeAll(): Promise<void>;
}

const OWNER_DRIVING =
  "The owner is driving the computer, so screenshots are paused. Wait for them to hand it back, or continue without the computer.";

export interface ChatTakeover {
  status: "pending" | "released" | "expired";
  reason: string;
}

export function takeoverOf(details: unknown): ChatTakeover | undefined {
  const own = details && typeof details === "object" ? (details as Record<string, unknown>) : {};
  const takeover = own.takeover as Record<string, unknown> | undefined;
  if (!takeover || typeof takeover !== "object") return undefined;
  const status = takeover.status;
  if (status !== "pending" && status !== "released" && status !== "expired") return undefined;
  return { status, reason: typeof takeover.reason === "string" ? takeover.reason : "" };
}

const managers = new Set<ComputerSessions>();

export function createComputerSessions(options: ComputerSessionsOptions): ComputerSessions {
  const clock = options.clock ?? realClock;
  const width = options.width ?? 1280;
  const height = options.height ?? 800;

  const live = createLiveSessions<ComputerDesktop, LiveComputer>({
    clock,
    idleMs: (options.idleMinutes ?? 10) * 60_000,
    humanDriverWaitMs: options.humanDriverWaitMs ?? 10 * 60_000,
    launch: (profile, onPhase) => options.transport.open(profile, { width, height, onPhase }),
    enter: (desktop, base) => ({ desktop, ...base }),
    surfaceOf: (entry) => entry.desktop,
    wipe: (profile) => options.transport.wipe(profile),
    checkProfile(profile) {
      if (!/^[\w-]{1,64}$/.test(profile)) throw new Error(`Invalid computer profile "${profile}".`);
    },
    touchOnOpen: true,
    touchOnHandBack: true,
    openWaitsForClose: false,
    sweepReleases: true,
    wipeCancelledOpen: true,
    closeErrors: "swallow",
    closedWhileOpening: "The computer was closed while it was starting.",
    describeOpenError: (error) => errorText(error),
    ownerDriving: (kind) =>
      new OwnerDrivingError(
        kind === "read"
          ? OWNER_DRIVING
          : "The owner is driving the computer; nothing was done. Wait and retry, or continue without the computer.",
      ),
    onRelease: (entry) => {
      entry.takeover = undefined;
    },
    handBackIdle: (profile) => void live.handBack(profile),
  });

  const ownerTakes = (profile: string) => {
    const entry = live.takeOver(profile);
    void entry?.desktop.interrupt().catch(survived("stopping the bot's input for the owner"));
  };

  const manager: ComputerSessions = {
    width,
    height,
    acquire: (profile) => live.open(profile),
    get: (profile) => live.peek(profile),
    async start(profile) {
      live.forgetOpenError(profile);
      return live.open(profile);
    },
    openState: (profile) => live.openState(profile),
    profiles: () => live.profiles(),
    readTurn: (profile) => live.read(profile, { allowWhileHuman: false }),
    actionTurn: (profile) =>
      live.act(profile, {
        finish: (entry) => live.agentTouch(entry),
      }),
    async setDriver(profile, driver) {
      if (driver === "human") {
        ownerTakes(profile);
        live.ownerInput(profile);
      } else live.handBack(profile);
    },
    ownerInput: (profile) => live.ownerInput(profile),
    ownerTouch: (profile) => live.ownerTouch(profile),
    async requestTakeover(profile, reason, ms) {
      const entry = await live.open(profile);
      if (live.peek(profile) !== entry) return "released";
      ownerTakes(profile);
      entry.takeover = { reason, since: clock.now() };
      return (await live.waitForHandBack(entry, ms)) ? "released" : "timeout";
    },
    drop(profile, desktop) {
      const entry = live.peek(profile);
      if (entry?.desktop === desktop) live.drop(profile, entry);
    },
    close: (profile, { wipe = false } = {}) => live.close(profile, { wipe }),
    closeAll: () => live.closeAll(),
  };
  managers.add(manager);
  return manager;
}

export async function closeAllComputerSessions(): Promise<void> {
  await Promise.allSettled([...managers].map((manager) => manager.closeAll()));
}
