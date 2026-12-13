import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { DesktopRefusedError } from "../../../../packages/computer-sdk/src/desktop";
import { createDesktopHelper } from "../../../../packages/computer-sdk/src/helper";
import { DESKTOP_HELPER_SOURCE } from "../../../../packages/computer-sdk/src/helper-script";
import {
  computerStackReadyCommand,
  installComputerStackCommand,
} from "../../../../packages/computer-sdk/src/vm-setup";
import { createX11ComputerTransport } from "../../../../packages/computer-sdk/src/x11";
import { until } from "../../fixtures/until";
import { fakeSandboxConnection, type FakeExecReply } from "./sandbox-connection-fake";

describe("the desktop helper over the sandbox connection", () => {
  function sandbox(helper: (request: Record<string, unknown>) => FakeExecReply) {
    const requests: Record<string, unknown>[] = [];
    const connection = fakeSandboxConnection({
      exec: (command, options) => {
        if (command === computerStackReadyCommand([])) return { stdout: "ready" };
        if (command === installComputerStackCommand([])) return {};
        if (!command.includes("The desktop is not running")) {
          return { stdout: "ok display=91 vnc=40123\n" };
        }
        if (!command.includes('.desktop-helper.py" "$PROFILE"')) return {};
        const request = JSON.parse(String(options.stdin)) as Record<string, unknown>;
        requests.push(request);
        return helper(request);
      },
      forward: async () => new PassThrough(),
    });
    return { connection, requests };
  }

  const open = (connection: ReturnType<typeof sandbox>["connection"]) =>
    createX11ComputerTransport({ connection }).open("bot-1", { width: 1280, height: 800 });

  const helperExecs = (connection: ReturnType<typeof sandbox>["connection"]) =>
    connection.execs.filter((e) => e.command.includes(".desktop-helper.py"));

  it("puts the helper on the VM once, then sends one JSON request per call on stdin", async () => {
    const { connection, requests } = sandbox((request) => ({
      stdout: `${JSON.stringify({
        id: request.id,
        result: { text: 'w1 frame "Notes"', windows: 1, nodes: 1, truncated: false },
      })}\n`,
    }));
    const desktop = await open(connection);
    expect(helperExecs(connection)).toEqual([]);

    expect(await desktop.observe({ window: "w1" })).toEqual({
      text: 'w1 frame "Notes"',
      windows: 1,
      nodes: 1,
      truncated: false,
    });
    await desktop.observe();

    const [install, first, second] = helperExecs(connection);
    expect(install.options.stdin).toBe(DESKTOP_HELPER_SOURCE);
    expect(install.command).toContain('cat > "$PROFILE/.desktop-helper.py"');
    expect(first.command).toContain(
      'exec /usr/bin/python3 "$PROFILE/.desktop-helper.py" "$PROFILE"',
    );
    expect(second.command).toBe(first.command);
    expect(helperExecs(connection)).toHaveLength(3);
    expect(requests.map(({ id, method, params }) => ({ id, method, params }))).toEqual([
      { id: 1, method: "observe", params: { window: "w1" } },
      { id: 2, method: "observe", params: {} },
    ]);
  });

  it("turns a refusal into an error that carries the way out", async () => {
    const { connection } = sandbox((request) => ({
      stdout: `${JSON.stringify({
        id: request.id,
        error: { code: "refused", message: "Frame f0 is not a recent capture.", hint: "px" },
      })}\n`,
    }));
    const desktop = await open(connection);
    const error = await desktop.gui("f0", [{ do: "click", x: 1, y: 2 }]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DesktopRefusedError);
    expect((error as DesktopRefusedError).message).toBe("Frame f0 is not a recent capture.");
    expect((error as DesktopRefusedError).hint).toBe("px");
  });

  it("says so when the helper answers with something else", async () => {
    const { connection } = sandbox(() => ({ stdout: "Traceback (most recent call last)\n" }));
    const desktop = await open(connection);
    await expect(desktop.capture()).rejects.toThrow("The desktop helper did not answer.");
  });

  it("raises the epoch when the owner takes over, so a batch still running stops", async () => {
    const { connection, requests } = sandbox((request) => ({
      stdout: `${JSON.stringify({
        id: request.id,
        result: { text: "", windows: 0, nodes: 0, truncated: false },
      })}\n`,
    }));
    const desktop = await open(connection);
    await desktop.observe();
    await desktop.interrupt();
    await desktop.observe();
    const [before, after] = requests.map((request) => Number(request.epoch));
    expect(after).toBeGreaterThan(before);
    const stop = connection.execs.find((e) => e.command.includes(".desktop-epoch"));
    expect(stop?.command).toContain(`${after} > "$PROFILE/.desktop-epoch.tmp"`);
  });
});

const PYTHONS = ["/usr/bin/python3", "/usr/bin/python3.12", "/usr/bin/python3.11"];
const NEEDED = ["Xvfb", "dbus-launch", "xfwm4", "mousepad", "xdotool", "wmctrl", "scrot"];

function realDesktopPython(): string | undefined {
  const has = (command: string) => spawnSync("which", [command]).status === 0;
  if (!NEEDED.every(has)) return undefined;
  return PYTHONS.find(
    (python) =>
      existsSync(python) &&
      spawnSync(python, [
        "-c",
        "import gi; gi.require_version('Atspi', '2.0'); gi.require_version('Gtk', '3.0'); from gi.repository import Atspi, Gtk",
      ]).status === 0,
  );
}

const python = realDesktopPython();

const UNREADABLE_APP = `
import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gtk
canvas = Gtk.Window(title="Canvas")
area = Gtk.DrawingArea()
area.set_size_request(300, 200)
area.set_can_focus(True)
canvas.add(area)
canvas.show_all()
blank = Gtk.Window(title="Blank")
blank.set_default_size(200, 120)
blank.show_all()
Gtk.main()
`;

function stopQuietly(child: ChildProcess): void {
  try {
    if (child.pid) process.kill(-child.pid);
    else child.kill();
  } catch (alreadyGone) {
    void alreadyGone;
  }
}

describe.skipIf(!python)("the desktop helper on a real X desktop", () => {
  const display = `:${150 + (process.pid % 300)}`;
  const state = mkdtempSync(path.join(tmpdir(), "ta-desk-"));
  const script = path.join(state, "helper.py");
  const children: ChildProcess[] = [];
  let env: NodeJS.ProcessEnv = {};
  let epoch = 1;

  const send = (line: string) =>
    new Promise<string>((resolve, reject) => {
      const child = spawn(python!, [script, state], { env });
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
      child.on("error", reject);
      child.on("close", () => resolve(out));
      child.stdin.end(line);
    });
  const helper = createDesktopHelper(send, () => epoch);
  const x = (...args: string[]) => {
    const done = spawnSync("xdotool", args, { env });
    return done.stdout.toString("utf8").trim();
  };

  beforeAll(async () => {
    writeFileSync(script, DESKTOP_HELPER_SOURCE);
    mkdirSync(path.join(state, "gtk-3.0"));
    writeFileSync(path.join(state, "gtk-3.0", "settings.ini"), "[Settings]\ngtk-cursor-blink=0\n");
    const start = (command: string, args: string[]) => {
      const child = spawn(command, args, { env, stdio: "ignore", detached: true });
      children.push(child);
    };
    env = { ...process.env, DISPLAY: display, HOME: state, XDG_CONFIG_HOME: state };
    start("Xvfb", [display, "-screen", "0", "1280x800x24"]);
    await until(() => existsSync(`/tmp/.X11-unix/X${display.slice(1)}`), "the X display");
    const bus = execFileSync("dbus-launch", ["--sh-syntax"], { env }).toString("utf8");
    const address = /DBUS_SESSION_BUS_ADDRESS='([^']+)'/.exec(bus)?.[1];
    const busPid = /DBUS_SESSION_BUS_PID=(\d+)/.exec(bus)?.[1];
    env = { ...env, DBUS_SESSION_BUS_ADDRESS: address, GTK_MODULES: "gail:atk-bridge" };
    if (busPid) children.push({ kill: () => process.kill(Number(busPid)) } as ChildProcess);
    start("xfwm4", []);
    start("mousepad", ["--disable-server"]);
    let last = "";
    await until(async () => {
      const seen = await helper.observe().catch(() => undefined);
      const now = `${x("getactivewindow")} ${seen?.text}`;
      const settled = now === last && now.includes('menu "File"');
      last = now;
      if (!settled) await new Promise((resolve) => setTimeout(resolve, 500));
      return settled;
    }, "Mousepad's window to finish opening");
  }, 60_000);

  afterAll(() => {
    for (const child of children.reverse()) {
      stopQuietly(child);
    }
    rmSync(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const refOf = (tree: string, line: RegExp) => {
    const found = tree.split("\n").find((candidate) => line.test(candidate));
    return found?.trim().split(" ")[0] ?? "";
  };

  it("reads the screen as a few lines of text with a ref per element", async () => {
    const seen = await helper.observe();
    const lines = seen.text.split("\n");
    expect(lines[0]).toMatch(/^w\d+ frame "\*?Untitled 1 - Mousepad" \(mousepad\)/);
    expect(seen.text).toMatch(/\n w\d+:r\d+ menu "File"\n/);
    expect(seen.text).toMatch(/\n w\d+:r\d+ text ""/);
    expect(seen.text).not.toContain("Save As");
    expect(seen.nodes).toBeLessThan(20);
  });

  it("types, opens a menu and picks an item by name in one call, and reports only the changes", async () => {
    const before = await helper.observe();
    const editor = refOf(before.text, /text ""/);
    const outcome = await helper.act([
      { do: "type", ref: editor, text: "hello from the test" },
      { do: "click", name: "File" },
      { do: "click", name: "Save As" },
    ]);
    expect(outcome).toMatchObject({ applied: 3, effect: "confirmed" });
    expect(outcome.diff).toMatch(/\+ w\d+ file chooser "Save As" \(mousepad\) \[active, modal\]/);
    expect(outcome.diff).toMatch(/~ w\d+ frame "\*Untitled 1 - Mousepad".*blocked by a dialog/);
    expect(outcome.diff).not.toContain('menu "File"');
    expect(outcome.active).toContain('"Save As"');

    const filled = await helper.act([{ do: "fill", name: "Name", text: "notes.txt" }]);
    expect(filled.effect).toBe("confirmed");
    expect(filled.diff).toMatch(/~ w\d+:r\d+ text "Name:" = "notes.txt"/);

    const closed = await helper.act([{ do: "key", keys: ["Escape"] }]);
    expect(closed.diff).toMatch(/- w\d+ file chooser "Save As"/);
    expect(closed.diff).toMatch(/text "" = ".*hello from the test/);
  }, 30_000);

  it("gives a confirmed batch back aimed by name, or says why it cannot", async () => {
    const seen = await helper.observe();
    const opened = await helper.act([{ do: "click", ref: refOf(seen.text, /menu "File"/) }], {
      recipe: true,
    });
    expect(opened.effect).toBe("confirmed");
    expect(opened.recipe).toBe('[{"do":"click","name":"File","role":"menu"}]');
    await helper.act([{ do: "key", keys: ["Escape"] }]);

    const typed = await helper.act([{ do: "type", ref: refOf(seen.text, /text ""/), text: "x" }], {
      recipe: true,
    });
    expect(typed.recipe).toBeUndefined();
    expect(typed.recipeGap).toBe(
      "Action 1 aims at an element with no name, so a later run cannot find it.",
    );
    expect((await helper.act([{ do: "click", name: "Edit" }])).recipe).toBeUndefined();
    await helper.act([{ do: "key", keys: ["Escape"] }]);
  }, 30_000);

  it("refuses a ref that is not on screen, and a name that fits nothing, without clicking", async () => {
    const pointer = x("getmouselocation");
    const stale = await helper.act([{ do: "click", ref: "w99:r1" }]);
    expect(stale).toMatchObject({ applied: 0, effect: "refused" });
    expect(stale.error).toContain("w99:r1 is not a ref from this desktop");
    const missing = await helper.act([{ do: "click", name: "Launch missiles" }]);
    expect(missing.error).toContain('Nothing on screen is named "Launch missiles"');
    expect(x("getmouselocation")).toBe(pointer);
  });

  it("captures a frame once per screen, and acts at its coordinates", async () => {
    const first = await helper.capture();
    expect(first.image.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    const again = await helper.capture();
    expect(again).toMatchObject({ frame: first.frame, unchanged: true });

    const done = await helper.gui(first.frame, [
      { do: "click", x: 300, y: 300 },
      { do: "type", text: " and pixels" },
    ]);
    expect(done).toEqual({ applied: 2 });
    const typed = await until(async () => {
      const seen = await helper.observe();
      return /and pixels/.test(seen.text) ? seen.text : undefined;
    }, "the typed text to reach the editor");
    expect(typed).toMatch(/text "" = ".*and pixels/);
    expect((await helper.capture()).frame).not.toBe(first.frame);
  }, 30_000);

  it("clicks nothing at coordinates from a frame once a window has moved", async () => {
    const frame = await helper.capture();
    spawnSync("wmctrl", ["-r", "Mousepad", "-e", "0,240,120,-1,-1"], { env });
    await until(async () => (await helper.capture()).frame !== frame.frame, "the window to move");
    const pointer = x("getmouselocation");
    const stale = await helper.gui(frame.frame, [{ do: "click", x: 300, y: 300 }]);
    expect(stale.applied).toBe(0);
    expect(stale.refused).toContain(`changed since frame ${frame.frame}`);
    expect(x("getmouselocation")).toBe(pointer);
    await expect(helper.gui("f0", [{ do: "move", x: 1, y: 1 }])).rejects.toBeInstanceOf(
      DesktopRefusedError,
    );
  }, 30_000);

  it("says which parts of the screen have nothing to read, and where to look instead", async () => {
    const app = spawn(python!, ["-c", UNREADABLE_APP], { env, stdio: "ignore", detached: true });
    try {
      const seen = await until(async () => {
        const now = (await helper.observe()).text;
        return now.includes('"Canvas"') && now.includes('"Blank"') ? now : undefined;
      }, "the two windows to open");
      expect(seen).toMatch(
        /\n w\d+:r\d+ drawing area "" \[pixels only: computer_gui zoom x=\d+ y=\d+ width=300 height=200\]/,
      );
      expect(seen).toMatch(
        /\nw\d+ frame "Blank" \(-c\)[^\n]* \(nothing readable here: use computer_gui\)/,
      );
    } finally {
      stopQuietly(app);
      await until(
        async () => !(await helper.observe()).text.includes('"Canvas"'),
        "the two windows to close",
      );
    }
  }, 30_000);

  it("stops answering a caller whose epoch the owner's takeover has passed", async () => {
    writeFileSync(path.join(state, ".desktop-epoch"), "5");
    await expect(helper.observe()).rejects.toThrow("The owner took control of the computer");
    epoch = 5;
    expect((await helper.observe()).windows).toBeGreaterThan(0);
  });
});
