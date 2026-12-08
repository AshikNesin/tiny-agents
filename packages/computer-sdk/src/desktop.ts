import type { Duplex } from "node:stream";

export type MouseButton = "left" | "right" | "middle";
export type ScrollDirection = "up" | "down" | "left" | "right";
export type KeyModifier = "ctrl" | "shift" | "alt" | "super";

export interface ComputerWindow {
  id: string;
  windowClass: string;
  title: string;
  active: boolean;
}

export interface ComputerApp {
  id: string;
  name: string;
}

export interface WindowBinding {
  windowClass: string;
  title?: string;
}

export type Point = { x: number; y: number };

export type ComputerAction =
  | {
      action: "click";
      x: number;
      y: number;
      button?: MouseButton;
      count?: number;
      modifiers?: KeyModifier[];
    }
  | { action: "move"; x: number; y: number }
  | { action: "drag"; from: Point; to: Point }
  | { action: "scroll"; x: number; y: number; direction: ScrollDirection; amount?: number }
  | { action: "type"; text: string }
  | { action: "key"; keys: string | string[]; repeat?: number }
  | { action: "wait"; ms: number };

const TARGET_MOVED = Symbol.for("@tiny-agents/target-moved");

export class WindowMismatchError extends Error {
  readonly [TARGET_MOVED] = true;
  readonly reason = "active window changed before typing";
  constructor(readonly actual: string) {
    super(`The active window is ${actual || "unknown"}, not the one this secret is bound to.`);
    this.name = "WindowMismatchError";
  }
}

export class DesktopGoneError extends Error {
  constructor(message = "The computer's desktop stopped running.") {
    super(message);
    this.name = "DesktopGoneError";
  }
}

export interface ComputerDesktop {
  readonly width: number;
  readonly height: number;
  vnc?: { openStream(): Promise<Duplex> };
  screenshot(region?: { x: number; y: number; width: number; height: number }): Promise<Buffer>;
  cursorPosition(): Promise<{ x: number; y: number }>;
  click(
    x: number,
    y: number,
    options: { button: MouseButton; count: number; modifiers: KeyModifier[] },
  ): Promise<void>;
  move(x: number, y: number): Promise<void>;
  drag(from: { x: number; y: number }, to: { x: number; y: number }): Promise<void>;
  scroll(x: number, y: number, direction: ScrollDirection, amount: number): Promise<void>;
  type(text: string): Promise<void>;
  key(chords: string[], repeat: number): Promise<void>;
  listWindows(): Promise<ComputerWindow[]>;
  focusWindow(id: string): Promise<void>;
  closeWindow(id: string): Promise<void>;
  listApps(): Promise<ComputerApp[]>;
  openApp(id: string): Promise<void>;
  clipboardGet(): Promise<string>;
  clipboardSet(text: string): Promise<void>;
  typeSecret(text: string, binding: WindowBinding): Promise<void>;
  actions(list: readonly ComputerAction[]): Promise<{ applied: number }>;
  onDisconnect?(listener: () => void): void;
  close(): Promise<void>;
}

export interface OpenDesktopOptions {
  width: number;
  height: number;
  onPhase?: (phase: "installing" | "starting") => void;
}

export interface ComputerTransport {
  open(profile: string, options: OpenDesktopOptions): Promise<ComputerDesktop>;
  wipe(profile: string): Promise<void>;
}
