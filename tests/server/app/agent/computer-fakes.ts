import type {
  AxOutcome,
  ComputerDesktop,
  ComputerTransport,
  ComputerWindow,
  WindowBinding,
} from "../../../../packages/computer-sdk/src/desktop";
import {
  DesktopGoneError,
  WindowMismatchError,
} from "../../../../packages/computer-sdk/src/desktop";

export const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

export const FAKE_TREE = [
  'w1 frame "Untitled 1 - Mousepad" (mousepad) [active]',
  ' w1:r1 menu "File"',
  ' w1:r2 text "" [focused]',
].join("\n");

export interface FakeComputer {
  transport: ComputerTransport;
  log: { method: string; args?: unknown; profile: string }[];
  opened: string[];
  wiped: string[];
  windows: ComputerWindow[];
  typedSecrets: { value: string; binding: WindowBinding }[];
  interrupts: string[];
  nextOutcome: Partial<AxOutcome> | undefined;
  actOptions: { recipe?: boolean } | undefined;
  guiChangesScreen: boolean;
  killNext(profile: string): void;
  failNextOpen(message: string): void;
  holdOpens(): () => void;
  desktop(profile: string): ComputerDesktop | undefined;
}

export function fakeComputer(): FakeComputer {
  const log: FakeComputer["log"] = [];
  const opened: string[] = [];
  const wiped: string[] = [];
  const typedSecrets: FakeComputer["typedSecrets"] = [];
  const dying = new Set<string>();
  const interrupts: string[] = [];
  let screen = 1;
  const desktops = new Map<string, ComputerDesktop>();
  let openFailure: string | undefined;
  let hold: Promise<void> | undefined;
  const windows: ComputerWindow[] = [
    { id: "0x02200003", windowClass: "mousepad.Mousepad", title: "Untitled 1", active: true },
    { id: "0x02400004", windowClass: "Thunar.Thunar", title: "Home", active: false },
  ];

  const transport: ComputerTransport = {
    async open(profile, options) {
      await hold;
      if (openFailure) {
        const message = openFailure;
        openFailure = undefined;
        throw new Error(message);
      }
      opened.push(profile);
      const listeners: (() => void)[] = [];
      const call = async (method: string, args?: unknown) => {
        log.push({ method, args, profile });
        if (dying.delete(profile)) {
          for (const listener of listeners.splice(0)) listener();
          throw new DesktopGoneError();
        }
      };
      const desktop: ComputerDesktop = {
        width: options.width,
        height: options.height,
        vnc: { openStream: async () => Promise.reject(new Error("no stream in tests")) },
        async screenshot(region) {
          await call("screenshot", region);
          return FAKE_JPEG;
        },
        async cursorPosition() {
          await call("cursorPosition");
          return { x: 10, y: 20 };
        },
        click: (x, y, opts) => call("click", { x, y, ...opts }),
        move: (x, y) => call("move", { x, y }),
        drag: (from, to) => call("drag", { from, to }),
        scroll: (x, y, direction, amount) => call("scroll", { x, y, direction, amount }),
        type: (text) => call("type", { text }),
        key: (chords, repeat) => call("key", { chords, repeat }),
        async listWindows() {
          await call("listWindows");
          return windows;
        },
        focusWindow: (id) => call("focusWindow", { id }),
        closeWindow: (id) => call("closeWindow", { id }),
        async listApps() {
          await call("listApps");
          return [{ id: "org.xfce.mousepad", name: "Mousepad" }];
        },
        openApp: (id) => call("openApp", { id }),
        async clipboardGet() {
          await call("clipboardGet");
          return "copied text";
        },
        clipboardSet: (text) => call("clipboardSet", { text }),
        async actions(list) {
          await call("actions", list);
          return { applied: list.length };
        },
        async observe(observeOptions) {
          await call("observe", observeOptions);
          return { text: FAKE_TREE, windows: 1, nodes: 3, truncated: false };
        },
        async act(list, actOptions) {
          await call("act", list);
          fake.actOptions = actOptions;
          const outcome = fake.nextOutcome;
          fake.nextOutcome = undefined;
          screen++;
          return {
            applied: list.length,
            effect: "confirmed",
            diff: '+ w1:r9 menu item "Save As..."',
            changes: 1,
            active: 'w1 frame "Untitled 1 - Mousepad" (mousepad) [active]',
            focus: 'w1:r1 menu "File" [focused]',
            ...outcome,
          };
        },
        async capture() {
          await call("capture");
          return { frame: `f${screen}`, image: FAKE_JPEG, unchanged: false };
        },
        async gui(frame, list) {
          await call("gui", { frame, actions: list });
          if (frame !== `f${screen}`) {
            return { applied: 0, refused: `Action 1: the windows moved since frame ${frame}.` };
          }
          if (fake.guiChangesScreen) screen++;
          return { applied: list.length };
        },
        async interrupt() {
          interrupts.push(profile);
        },
        async typeSecret(value, binding) {
          await call("typeSecret", { binding });
          const active = windows.find((w) => w.active);
          const classes = active?.windowClass.toLowerCase().split(".") ?? [];
          if (
            !active ||
            !classes.includes(binding.windowClass.toLowerCase()) ||
            !active.title.toLowerCase().includes((binding.title ?? "").toLowerCase())
          ) {
            throw new WindowMismatchError(`${active?.windowClass} — ${active?.title}`);
          }
          typedSecrets.push({ value, binding });
        },
        onDisconnect: (listener) => void listeners.push(listener),
        async close() {
          log.push({ method: "close", profile });
        },
      };
      desktops.set(profile, desktop);
      return desktop;
    },
    async wipe(profile) {
      wiped.push(profile);
    },
  };

  const fake: FakeComputer = {
    transport,
    log,
    opened,
    wiped,
    windows,
    typedSecrets,
    interrupts,
    nextOutcome: undefined,
    actOptions: undefined,
    guiChangesScreen: true,
    killNext: (profile) => void dying.add(profile),
    failNextOpen: (message) => void (openFailure = message),
    holdOpens() {
      let release!: () => void;
      hold = new Promise((resolve) => (release = resolve));
      return () => {
        hold = undefined;
        release();
      };
    },
    desktop: (profile) => desktops.get(profile),
  };
  return fake;
}
