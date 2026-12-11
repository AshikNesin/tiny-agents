import type { Duplex } from "node:stream";
import type { Sandbox } from "@tiny-agents/sandbox-sdk";
import type {
  AxAction,
  AxObservation,
  ActOptions,
  AxOutcome,
  Frame,
  GuiAction,
  GuiOutcome,
  ObserveOptions,
  ComputerAction,
  ComputerApp,
  ComputerDesktop,
  ComputerWindow,
  KeyModifier,
  MouseButton,
  Point,
  ScrollDirection,
} from "./desktop";
import { createX11ComputerTransport } from "./x11";

export interface OpenComputerOptions {
  profile?: string;
  width?: number;
  height?: number;
  packages?: string[];
  onPhase?: (phase: "installing" | "starting") => void;
}

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClickOptions {
  button?: MouseButton;
  count?: number;
  modifiers?: KeyModifier[];
}

export interface VncView {
  openStream(): Promise<Duplex>;
}

export interface Computer {
  readonly width: number;
  readonly height: number;
  readonly live: { kind: "vnc"; view: VncView } | undefined;
  screenshot(region?: Region): Promise<Uint8Array>;
  cursor(): Promise<Point>;
  click(x: number, y: number, options?: ClickOptions): Promise<void>;
  move(x: number, y: number): Promise<void>;
  drag(from: Point, to: Point): Promise<void>;
  scroll(x: number, y: number, direction: ScrollDirection, amount?: number): Promise<void>;
  type(text: string): Promise<void>;
  key(keys: string | string[], options?: { repeat?: number }): Promise<void>;
  actions(list: readonly ComputerAction[]): Promise<{ applied: number }>;
  readonly ax: {
    observe(options?: ObserveOptions): Promise<AxObservation>;
    act(actions: readonly AxAction[], options?: ActOptions): Promise<AxOutcome>;
  };
  capture(): Promise<Frame>;
  gui(frame: string, actions: readonly GuiAction[]): Promise<GuiOutcome>;
  readonly windows: {
    list(): Promise<ComputerWindow[]>;
    focus(id: string): Promise<void>;
    close(id: string): Promise<void>;
  };
  readonly apps: {
    list(): Promise<ComputerApp[]>;
    open(id: string): Promise<void>;
  };
  readonly clipboard: {
    read(): Promise<string>;
    write(text: string): Promise<void>;
  };
  typeSecret(
    text: string,
    options: { window: { windowClass: string; title?: string } },
  ): Promise<void>;
  close(options?: { wipe?: boolean }): Promise<void>;
}

function computerOf(desktop: ComputerDesktop, wipe: () => Promise<void>): Computer {
  return {
    width: desktop.width,
    height: desktop.height,
    live: desktop.vnc ? { kind: "vnc", view: desktop.vnc } : undefined,
    screenshot: (region) => desktop.screenshot(region),
    cursor: () => desktop.cursorPosition(),
    click: (x, y, options = {}) =>
      desktop.click(x, y, {
        button: options.button ?? "left",
        count: options.count ?? 1,
        modifiers: options.modifiers ?? [],
      }),
    move: (x, y) => desktop.move(x, y),
    drag: (from, to) => desktop.drag(from, to),
    scroll: (x, y, direction, amount = 3) => desktop.scroll(x, y, direction, amount),
    type: (text) => desktop.type(text),
    key: (keys, options = {}) =>
      desktop.key(typeof keys === "string" ? [keys] : keys, options.repeat ?? 1),
    actions: (list) => desktop.actions(list),
    ax: {
      observe: (options) => desktop.observe(options),
      act: (list, options) => desktop.act(list, options),
    },
    capture: () => desktop.capture(),
    gui: (frame, list) => desktop.gui(frame, list),
    windows: {
      list: () => desktop.listWindows(),
      focus: (id) => desktop.focusWindow(id),
      close: (id) => desktop.closeWindow(id),
    },
    apps: {
      list: () => desktop.listApps(),
      open: (id) => desktop.openApp(id),
    },
    clipboard: {
      read: () => desktop.clipboardGet(),
      write: (text) => desktop.clipboardSet(text),
    },
    typeSecret: (text, options) => desktop.typeSecret(text, options.window),
    async close(options = {}) {
      await desktop.close();
      if (options.wipe) await wipe();
    },
  };
}

export async function openComputer(
  box: Sandbox,
  options: OpenComputerOptions = {},
): Promise<Computer> {
  const profile = options.profile ?? "default";
  const transport = createX11ComputerTransport({
    connection: box.connection,
    ...(options.packages ? { extraPackages: options.packages } : {}),
  });
  const desktop = await transport.open(profile, {
    width: options.width ?? 1280,
    height: options.height ?? 800,
    ...(options.onPhase ? { onPhase: options.onPhase } : {}),
  });
  return computerOf(desktop, () => transport.wipe(profile));
}
