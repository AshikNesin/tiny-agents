import { PassThrough } from "node:stream";
import { describe, expect, it } from "vite-plus/test";
import { sandbox } from "../../../packages/sandbox-sdk/src/sandbox";
import { openComputer } from "../../../packages/computer-sdk/src/computer";
import {
  computerStackReadyCommand,
  teardownDesktopCommand,
  wipeDesktopCommand,
} from "../../../packages/computer-sdk/src/vm-setup";
import { fakeSandboxConnection, type FakeExecReply } from "../sandbox-sdk/sandbox-connection-fake";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function box(tool: (command: string) => FakeExecReply = () => ({ stdout: JPEG })) {
  const connection = fakeSandboxConnection({
    exec: (command) => {
      if (command.includes("The desktop is not running")) return tool(command);
      if (command === computerStackReadyCommand([])) return { stdout: "ready\n" };
      return { stdout: "ok display=91 vnc=40123\n" };
    },
    forward: async () => new PassThrough(),
  });
  return { connection, box: sandbox(connection) };
}

const toolCalls = (connection: ReturnType<typeof box>["connection"]) =>
  connection.execs.filter((e) => e.command.includes("The desktop is not running"));

describe("openComputer", () => {
  it("opens a desktop on a box with defaults and a VNC live view", async () => {
    const { connection, box: b } = box();
    const desktop = await openComputer(b);
    expect([desktop.width, desktop.height]).toEqual([1280, 800]);
    expect(desktop.live?.kind).toBe("vnc");
    await desktop.live!.view.openStream();
    expect(connection.forwards).toEqual([40123]);
    expect(await desktop.screenshot()).toEqual(JPEG);
  });

  it("clicks with the left button once when no options are given", async () => {
    const { connection, box: b } = box(() => ({}));
    const desktop = await openComputer(b);
    await desktop.click(10, 20);
    expect(toolCalls(connection).at(-1)!.command).toContain(
      "/usr/bin/xdotool mousemove 10 20 sleep 0.05 click --repeat 1 --delay 80 1",
    );
  });

  it("stops the desktop on close, and deletes its profile only when asked", async () => {
    const { connection, box: b } = box(() => ({}));
    const dir = ".tiny-agents/computer-profiles/work";
    const desktop = await openComputer(b, { profile: "work" });
    await desktop.close({ wipe: true });
    const commands = connection.execs.map((e) => e.command);
    expect(commands).toContain(teardownDesktopCommand(dir));
    expect(commands.at(-1)).toBe(wipeDesktopCommand(dir));
  });
});

describe("desktop.actions", () => {
  it("runs a click, a typed text and a key in one command", async () => {
    const { connection, box: b } = box(() => ({}));
    const desktop = await openComputer(b);
    const before = toolCalls(connection).length;
    const result = await desktop.actions([
      { action: "click", x: 640, y: 400 },
      { action: "type", text: "tiny 'agents'" },
      { action: "key", keys: "Return" },
    ]);
    expect(result).toEqual({ applied: 3 });
    const calls = toolCalls(connection);
    expect(calls.length - before).toBe(1);
    const command = calls.at(-1)!.command;
    expect(command).toContain("mousemove 640 400");
    expect(command).toContain("type --clearmodifiers --delay 12 -- ");
    expect(command).toContain("key --clearmodifiers --repeat 1 --delay 80 -- Return");
    expect(command).toContain("Action 3 (key) failed");
  });

  it("says which action failed", async () => {
    const { box: b } = box(() => ({ exitCode: 1, stderr: "Action 2 (type) failed" }));
    const desktop = await openComputer(b);
    await expect(
      desktop.actions([
        { action: "move", x: 1, y: 1 },
        { action: "type", text: "x" },
      ]),
    ).rejects.toThrow("Could not run the actions: Action 2 (type) failed");
  });

  it("refuses a bad modifier, a long wait or an empty list before running anything", async () => {
    const { connection, box: b } = box(() => ({}));
    const desktop = await openComputer(b);
    const before = toolCalls(connection).length;
    const badModifier = [
      { action: "click", x: 1, y: 1, modifiers: ["ctrl; reboot"] },
    ] as unknown as Parameters<typeof desktop.actions>[0];
    await expect(desktop.actions(badModifier)).rejects.toThrow("Not a modifier: ctrl; reboot");
    await expect(desktop.actions([{ action: "wait", ms: 60_000 }])).rejects.toThrow(
      "wait takes 0 to 10000 ms",
    );
    await expect(desktop.actions([])).rejects.toThrow("actions takes 1 to 50 actions");
    expect(toolCalls(connection).length).toBe(before);
  });
});
