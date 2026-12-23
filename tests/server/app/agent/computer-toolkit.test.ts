import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Capability } from "../../../../packages/agent/src/capabilities";
import {
  checkAxActions,
  checkGuiActions,
  createComputerSessions,
  createComputerToolkit,
  type ComputerSessions,
} from "../../../../packages/agent/src/toolkits/computer";
import { normalizeKeys } from "../../../../packages/agent/src/toolkits/computer-keys";
import { windowTarget } from "../../../../packages/agent/src/toolkits/computer-secret";
import { takeoverOf } from "../../../../packages/agent/src/toolkits/owner-takeover";
import { WaitTracker } from "../../../../packages/agent/src/waiting";
import {
  FAKE_JPEG,
  FAKE_TREE,
  fakeComputer,
  type FakeComputer,
} from "../../computer-sdk/computer-fakes";

const sessionsList: ComputerSessions[] = [];
let unattended = false;
afterEach(async () => {
  vi.useRealTimers();
  await Promise.allSettled(sessionsList.splice(0).map((s) => s.closeAll()));
});

function setup(options: { humanDriverWaitMs?: number; ownerWaits?: WaitTracker } = {}) {
  const fake = fakeComputer();
  const sessions = createComputerSessions({
    transport: fake.transport,
    width: 1280,
    height: 800,
    humanDriverWaitMs: options.humanDriverWaitMs,
  });
  sessionsList.push(sessions);
  const toolkit = createComputerToolkit({
    sessions,
    takeoverWaitMs: 2_000,
    ownerWaits: options.ownerWaits,
    resolveProfile: (id) => (id === 7 ? "bot-7" : "shared"),
  });
  return { fake, sessions, toolkit };
}

async function run(
  capability: Capability,
  name: string,
  args: Record<string, unknown> = {},
  conversationId = "4242",
  details: unknown[] = [],
) {
  const tool = capability.extension.tools!.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  const api = {
    conversationId,
    taskId: "1",
    memo: async (_key: string, value: unknown) => value,
    snapshot: async () => (unattended ? { unattended: true, allow: [] } : null),
    details: async (value: unknown) => void details.push(value),
  } as unknown as ToolExecutionApi;
  const result = (await tool.execute(
    args as never,
    api,
    BACKGROUND_CONTEXT,
  )) as ToolExecutionResult;
  const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
  const images = (result.output ?? []).filter((b) => b.type === "image");
  return { ...result, text, images };
}

const methods = (fake: FakeComputer) => fake.log.map((entry) => entry.method);

const ax = (toolkit: Capability, args: Record<string, unknown>, conversationId = "4242") =>
  run(toolkit, "computer_ax", args, conversationId);
const gui = (toolkit: Capability, args: Record<string, unknown>, conversationId = "4242") =>
  run(toolkit, "computer_gui", args, conversationId);

describe("computer toolkit", () => {
  it("offers no tools without a desktop, but lists them with the setup hint", () => {
    const toolkit = createComputerToolkit({ setupHint: "Set SANDBOX_HOST to use the computer." });
    expect(toolkit.extension.tools).toEqual([]);
    expect(toolkit.tools.map((t) => t.name)).toEqual([
      "computer_ax",
      "computer_gui",
      "computer_request_takeover",
    ]);
    expect(toolkit.setupHint).toMatch(/SANDBOX_HOST/);
  });

  it("is four tools at most, and the two that act never replay", () => {
    const { toolkit } = setup();
    const info = Object.fromEntries(toolkit.tools.map((t) => [t.name, t]));
    expect(info.computer_ax.readOnly).toBeFalsy();
    expect(info.computer_gui.readOnly).toBeFalsy();
    expect(info.computer_request_takeover.readOnly).toBe(true);
    const offered = Object.fromEntries(toolkit.extension.tools!.map((t) => [t.name, t]));
    expect(Object.keys(offered).sort()).toEqual(toolkit.tools.map((t) => t.name).sort());
    expect(offered.computer_ax.replay).toBe("unsafe");
    expect(offered.computer_gui.replay).toBe("unsafe");
  });

  it("opens the desktop lazily and reads it as text, with no screenshot", async () => {
    const { fake, toolkit } = setup();
    expect(fake.opened).toEqual([]);
    const result = await ax(toolkit, { op: "observe" });
    expect(result.isError).toBeFalsy();
    expect(result.text).toBe(FAKE_TREE);
    expect(result.images).toEqual([]);
    expect(fake.opened).toEqual(["shared"]);
    expect(methods(fake)).toEqual(["observe"]);
  });

  it("uses the profile the app resolves for the conversation", async () => {
    const { fake, toolkit } = setup();
    await ax(toolkit, { op: "observe" }, "7");
    await ax(toolkit, { op: "observe" }, "8");
    expect(fake.opened).toEqual(["bot-7", "shared"]);
  });

  it("observes one window, or lists windows only", async () => {
    const { fake, toolkit } = setup();
    await ax(toolkit, { op: "observe", window: "w2", max: 50 });
    await ax(toolkit, { op: "windows" });
    expect(fake.log.map((e) => e.args)).toEqual([{ window: "w2", max: 50 }, { windowsOnly: true }]);
  });

  it("runs a batch of semantic actions in one call and answers with what changed, not a picture", async () => {
    const { fake, toolkit } = setup();
    const result = await ax(toolkit, {
      op: "act",
      actions: [
        { do: "click", name: "File" },
        { do: "click", ref: "w1:r9", count: 2 },
        { do: "fill", ref: "w1:r2", text: "notes.txt" },
        { do: "key", keys: "Ctrl+S enter", repeat: 2 },
        { do: "wait", ms: 200 },
      ],
    });
    expect(result.isError).toBeFalsy();
    expect(result.text).toBe(
      [
        "Did 5 of 5 actions. Effect: confirmed.",
        "Changes (+ new, - gone, ~ changed):",
        '+ w1:r9 menu item "Save As..."',
        'Active: w1 frame "Untitled 1 - Mousepad" (mousepad) [active]',
        'Focus: w1:r1 menu "File" [focused]',
      ].join("\n"),
    );
    expect(result.images).toEqual([]);
    expect(result.details).toEqual({ effect: "confirmed" });
    expect(fake.log).toEqual([
      {
        method: "act",
        profile: "shared",
        args: [
          { do: "click", name: "File" },
          { do: "click", ref: "w1:r9", count: 2 },
          { do: "fill", ref: "w1:r2", text: "notes.txt" },
          { do: "key", keys: ["ctrl+S", "Return"], repeat: 2 },
          { do: "wait", ms: 200 },
        ],
      },
    ]);
  });

  it("says when an action could not be confirmed, and points at the screenshot tool", async () => {
    const { fake, toolkit } = setup();
    fake.nextOutcome = { effect: "suspected_noop", hint: "px", diff: "", changes: 0 };
    const noop = await ax(toolkit, { op: "act", actions: [{ do: "click", ref: "w1:r1" }] });
    expect(noop.isError).toBeFalsy();
    expect(noop.text).toContain("Effect: suspected_noop.");
    expect(noop.text).toContain("the action probably did nothing");
    expect(noop.text).toContain("computer_gui capture");

    fake.nextOutcome = {
      applied: 1,
      effect: "refused",
      hint: "foreground",
      error: "Action 2: w1:r9 is covered by another window.",
    };
    const refused = await ax(toolkit, {
      op: "act",
      actions: [
        { do: "click", ref: "w1:r1" },
        { do: "click", ref: "w1:r9" },
      ],
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain(
      "Stopped after 1 of 2 actions. Action 2: w1:r9 is covered by another window.",
    );
    expect(refused.text).toContain("focus_window");
  });

  it("gives a batch back aimed by name only when asked, with why when it cannot", async () => {
    const { fake, toolkit } = setup();
    const actions = [{ do: "click", ref: "w1:r1" }];
    const plain = await ax(toolkit, { op: "act", actions });
    expect(fake.actOptions).toEqual({ recipe: false });
    expect(plain.text).not.toContain("Recipe");

    fake.nextOutcome = { recipe: '[{"do":"click","name":"File","role":"menu"}]' };
    const kept = await ax(toolkit, { op: "act", actions, recipe: true });
    expect(fake.actOptions).toEqual({ recipe: true });
    expect(kept.text).toContain('save_skill):\n[{"do":"click","name":"File","role":"menu"}]');

    fake.nextOutcome = { recipeGap: "Action 1 aims at an element with no name." };
    const gap = await ax(toolkit, { op: "act", actions, recipe: true });
    expect(gap.text).toContain("No recipe: Action 1 aims at an element with no name.");
  });

  it("refuses a malformed action before touching the desktop", async () => {
    const { fake, toolkit } = setup();
    for (const [actions, message] of [
      [[{ do: "click" }], "Action 1: click needs a ref from observe, or a name."],
      [[{ do: "fill", ref: "w1:r2" }], "Action 1: fill needs text."],
      [[{ do: "key", keys: "ctrl+$(reboot)" }], "Not a key name: $(reboot)"],
      [[{ do: "wait", ms: 10 }, { do: "close_window" }], "Action 2: close_window needs window."],
    ] as const) {
      const result = await ax(toolkit, { op: "act", actions });
      expect(result.isError, message).toBe(true);
      expect(result.text).toContain(message);
    }
    expect(
      await gui(toolkit, { op: "act", frame: "f1", actions: [{ do: "click", x: 5 }] }),
    ).toMatchObject({
      isError: true,
      text: "Action 1: click needs x and y.",
    });
    expect(fake.log).toEqual([]);
  });

  it("never echoes typed or clipboard text in its result", async () => {
    const { fake, toolkit } = setup();
    const secret = "hunter2-typed-text";
    const typed = await ax(toolkit, { op: "act", actions: [{ do: "type", text: secret }] });
    expect(JSON.stringify(typed)).not.toContain(secret);
    const clip = await ax(toolkit, { op: "clipboard", text: secret });
    expect(clip.text).toBe(`Put ${secret.length} characters on the clipboard.`);
    expect(fake.log.find((e) => e.method === "clipboardSet")?.args).toEqual({ text: secret });
    expect((await ax(toolkit, { op: "clipboard" })).text).toBe("copied text");
  });

  it("flags chords that close windows or quit apps", () => {
    expect(normalizeKeys("alt+F4").closing).toBe(true);
    expect(normalizeKeys("ctrl+q").closing).toBe(true);
    expect(normalizeKeys("Control+W").closing).toBe(true);
    expect(normalizeKeys("shift+ctrl+q").closing).toBe(true);
    expect(normalizeKeys("ctrl+s Return").closing).toBe(false);
    expect(normalizeKeys("Down Down alt+f4").closing).toBe(true);
    expect(normalizeKeys("cmd+space").chords).toEqual(["super+space"]);
    expect(normalizeKeys("ctrl").chords).toEqual(["ctrl"]);
    expect(() => normalizeKeys("hyper+a")).toThrow(/modifier/);
    expect(() => normalizeKeys("")).toThrow();
  });

  it("asks for an act that closes something, and never for a read", () => {
    expect(checkAxActions([{ do: "click", name: "Save" }]).asks).toBe(false);
    expect(checkAxActions([{ do: "key", keys: "ctrl+s" }]).asks).toBe(false);
    expect(checkAxActions([{ do: "key", keys: "alt+F4" }]).asks).toBe(true);
    expect(checkAxActions([{ do: "close_window", window: "w2" }]).asks).toBe(true);
    expect(checkGuiActions([{ do: "click", x: 1, y: 2 }]).asks).toBe(false);
    expect(checkGuiActions([{ do: "key", keys: "ctrl+q" }]).asks).toBe(true);
  });

  it("lists the apps open_app can start", async () => {
    const { toolkit } = setup();
    expect((await ax(toolkit, { op: "apps" })).text).toBe("org.xfce.mousepad — Mousepad");
  });

  it("captures a frame, and binds pixel actions to it", async () => {
    const { fake, toolkit } = setup();
    const shot = await gui(toolkit, { op: "capture" });
    expect(shot.text).toBe("Frame f1 of the 1280x800 desktop.");
    expect(shot.images).toEqual([
      { type: "image", data: FAKE_JPEG.toString("base64"), mimeType: "image/jpeg" },
    ]);
    expect(shot.details).toEqual({ screenshot: true });

    const missing = await gui(toolkit, { op: "act", actions: [{ do: "click", x: 5, y: 5 }] });
    expect(missing.isError).toBe(true);
    expect(missing.text).toBe("act needs the frame its coordinates were read from. Capture first.");

    const clicked = await gui(toolkit, {
      op: "act",
      frame: "f1",
      actions: [
        { do: "click", x: 100, y: 200, count: 2, modifiers: ["ctrl", "ctrl"] },
        { do: "scroll", x: 100, y: 200, direction: "down" },
      ],
    });
    expect(clicked.text).toBe("Did 2 of 2 actions.Frame f2 of the 1280x800 desktop.");
    expect(clicked.images).toHaveLength(1);
    expect(fake.log.find((e) => e.method === "gui")?.args).toEqual({
      frame: "f1",
      actions: [
        { do: "click", x: 100, y: 200, count: 2, modifiers: ["ctrl"] },
        { do: "scroll", x: 100, y: 200, direction: "down" },
      ],
    });

    const stale = await gui(toolkit, {
      op: "act",
      frame: "f1",
      actions: [{ do: "click", x: 1, y: 1 }],
    });
    expect(stale.isError).toBe(true);
    expect(stale.text).toContain("Stopped after 0 of 1 actions.");
  });

  it("sends no second picture when an action left the screen as it was", async () => {
    const { fake, toolkit } = setup();
    await gui(toolkit, { op: "capture" });
    fake.guiChangesScreen = false;
    const same = await gui(toolkit, {
      op: "act",
      frame: "f1",
      actions: [{ do: "move", x: 10, y: 10 }],
    });
    expect(same.images).toEqual([]);
    expect(same.text).toBe(
      "Did 1 of 1 actions.The screen is unchanged: still frame f1, already shown above.",
    );
    const again = await gui(toolkit, { op: "capture" });
    expect(again.images).toHaveLength(1);

    const quiet = await gui(toolkit, {
      op: "act",
      frame: "f1",
      capture: false,
      actions: [{ do: "type", text: "hi" }],
    });
    expect(quiet.text).toBe("Did 1 of 1 actions.");
    expect(methods(fake).filter((m) => m === "capture")).toHaveLength(3);
  });

  it("refuses to look while the owner drives, so nothing they type is seen", async () => {
    const { fake, sessions, toolkit } = setup();
    await gui(toolkit, { op: "capture" });
    await sessions.setDriver("shared", "human");
    expect(fake.interrupts).toEqual(["shared"]);
    for (const [name, args] of [
      ["computer_gui", { op: "capture" }],
      ["computer_gui", { op: "zoom", region: { x: 0, y: 0, width: 100, height: 100 } }],
      ["computer_ax", { op: "observe" }],
      ["computer_ax", { op: "clipboard" }],
    ] as const) {
      const result = await run(toolkit, name, args);
      expect(result.isError, args.op).toBe(true);
      expect(result.text, args.op).toMatch(/owner is driving/);
      expect(result.images, args.op).toEqual([]);
    }
    expect(methods(fake)).toEqual(["capture"]);
  });

  it("waits for the owner to hand back before acting, then acts", async () => {
    const { fake, sessions, toolkit } = setup();
    await ax(toolkit, { op: "observe" });
    await sessions.setDriver("shared", "human");
    const pending = ax(toolkit, { op: "act", actions: [{ do: "click", ref: "w1:r1" }] });
    await new Promise((r) => setTimeout(r, 30));
    expect(methods(fake)).toEqual(["observe"]);
    await sessions.setDriver("shared", "agent");
    const result = await pending;
    expect(result.isError).toBeFalsy();
    expect(methods(fake)).toEqual(["observe", "act"]);
  });

  it("gives up on an action after the bounded wait, without acting", async () => {
    vi.useFakeTimers();
    const { fake, sessions, toolkit } = setup({ humanDriverWaitMs: 30 });
    await ax(toolkit, { op: "observe" });
    await sessions.setDriver("shared", "human");
    const pending = ax(toolkit, { op: "act", actions: [{ do: "type", text: "hello" }] });
    await vi.advanceTimersByTimeAsync(30);
    const result = await pending;
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/owner is driving/);
    expect(methods(fake)).toEqual(["observe"]);
  });

  it("asks the owner to take over, waits, and returns what they left", async () => {
    const ownerWaits = new WaitTracker();
    const { fake, sessions, toolkit } = setup({ ownerWaits });
    const details: unknown[] = [];
    const pending = run(
      toolkit,
      "computer_request_takeover",
      { reason: "Sign in to  the mail app" },
      "4242",
      details,
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(takeoverOf(details[0])).toEqual({
      status: "pending",
      reason: "Sign in to the mail app",
    });
    expect(sessions.get("shared")?.driver).toBe("human");
    expect(sessions.get("shared")?.takeover?.reason).toBe("Sign in to the mail app");
    expect(fake.interrupts).toEqual(["shared"]);
    expect(ownerWaits.count(4242)).toBe(1);
    expect((await gui(toolkit, { op: "capture" })).isError).toBe(true);

    await sessions.setDriver("shared", "agent");
    const result = await pending;
    expect(result.isError).toBeFalsy();
    expect(result.text).toMatch(/handed the computer back/);
    expect(result.text).toContain("Frame f1 of the 1280x800 desktop.");
    expect(result.images).toHaveLength(1);
    expect(takeoverOf(result.details)?.status).toBe("released");
    expect(sessions.get("shared")?.takeover).toBeUndefined();
    expect(ownerWaits.count(4242)).toBe(0);
  });

  it("reports a takeover nobody answered without handing control back", async () => {
    const { sessions, toolkit } = setup();
    const tool = createComputerToolkit({
      sessions,
      takeoverWaitMs: 20,
    });
    const result = await run(tool, "computer_request_takeover", { reason: "Pay the invoice" });
    expect(result.isError).toBe(true);
    expect(result.text).toBe(
      "The owner has not handed the computer back yet. Tell them what you need and stop here.",
    );
    expect(result.details).toEqual({ takeover: { status: "expired", reason: "Pay the invoice" } });
    void toolkit;
  });

  it("refuses a takeover in a scheduled run, where nobody can take over", async () => {
    const { fake, toolkit } = setup();
    const details: unknown[] = [];
    unattended = true;
    try {
      const refused = await run(
        toolkit,
        "computer_request_takeover",
        { reason: "Sign in" },
        "4242",
        details,
      );
      expect(refused.isError).toBe(true);
      expect(refused.text).toBe(
        "Nobody can take over the computer here: this is a scheduled routine run. Finish without it and say what was needed.",
      );
      expect(refused.details).toEqual({ approval: "refused" });
      expect(details).toEqual([]);
      expect(fake.interrupts).toEqual([]);
    } finally {
      unattended = false;
    }
  });

  it("relaunches a dead desktop for a read, but never repeats an action on a new one", async () => {
    const { fake, toolkit } = setup();
    await ax(toolkit, { op: "observe" });
    fake.killNext("shared");
    const seen = await ax(toolkit, { op: "observe" });
    expect(seen.isError).toBeFalsy();
    expect(fake.opened).toEqual(["shared", "shared"]);

    fake.killNext("shared");
    const click = await ax(toolkit, { op: "act", actions: [{ do: "click", ref: "w1:r1" }] });
    expect(click.isError).toBe(true);
    expect(click.text).toMatch(/desktop stopped/);
    expect(fake.log.filter((e) => e.method === "act")).toHaveLength(1);
    await ax(toolkit, { op: "observe" });
    expect(fake.opened).toEqual(["shared", "shared", "shared"]);
  });

  it("zooms into a region clipped to the desktop", async () => {
    const { fake, toolkit } = setup();
    const result = await gui(toolkit, {
      op: "zoom",
      region: { x: 1200, y: 700, width: 400, height: 400 },
    });
    expect(result.isError).toBeFalsy();
    expect(result.text).toBe("Region 80x100 at (1200, 700).");
    expect(fake.log.find((e) => e.method === "screenshot")?.args).toEqual({
      x: 1200,
      y: 700,
      width: 80,
      height: 100,
    });
  });

  it("binds vault targets to a window by class and title", () => {
    expect(windowTarget("firefox", "  Sign in ")).toBe("firefox — “Sign in”");
    expect(windowTarget("mousepad")).toBe("mousepad");
  });
});

describe("computer sessions", () => {
  it("shares one launch between concurrent callers and reports the starting phase", async () => {
    const fake = fakeComputer();
    const sessions = createComputerSessions({ transport: fake.transport });
    sessionsList.push(sessions);
    const release = fake.holdOpens();
    const a = sessions.acquire("shared");
    const b = sessions.acquire("shared");
    expect(sessions.openState("shared")).toEqual({ opening: true, phase: "starting" });
    release();
    expect(await a).toBe(await b);
    expect(fake.opened).toEqual(["shared"]);
  });

  it("reports an open failure until the next attempt", async () => {
    const fake = fakeComputer();
    const sessions = createComputerSessions({ transport: fake.transport });
    sessionsList.push(sessions);
    fake.failNextOpen("No free X display on the VM");
    await expect(sessions.start("shared")).rejects.toThrow(/No free X display/);
    expect(sessions.openState("shared")).toEqual({
      opening: false,
      error: "No free X display on the VM",
    });
    await sessions.start("shared");
    expect(sessions.openState("shared")).toEqual({ opening: false });
  });

  it("closes and wipes a profile, waking anything waiting on the owner", async () => {
    const fake = fakeComputer();
    const sessions = createComputerSessions({ transport: fake.transport });
    sessionsList.push(sessions);
    await sessions.acquire("shared");
    const takeover = sessions.requestTakeover("shared", "Sign in", 60_000);
    await sessions.close("shared", { wipe: true });
    expect(await takeover).toBe("released");
    expect(sessions.get("shared")).toBeUndefined();
    expect(fake.wiped).toEqual(["shared"]);
    expect(fake.log.map((e) => e.method)).toEqual(["close"]);
  });

  it("closes idle desktops on the sweep, but not one the owner drives", async () => {
    let now = 0;
    const intervals: (() => void)[] = [];
    const fake = fakeComputer();
    const sessions = createComputerSessions({
      transport: fake.transport,
      idleMinutes: 1,
      clock: {
        now: () => now,
        setTimeout: () => 0,
        clearTimeout: () => undefined,
        setInterval: (fn) => {
          intervals.push(fn);
          return 0;
        },
        clearInterval: () => undefined,
      },
    });
    sessionsList.push(sessions);
    await sessions.acquire("a");
    await sessions.acquire("b");
    await sessions.setDriver("b", "human");
    now = 5 * 60_000;
    for (const tick of intervals) tick();
    expect(sessions.profiles()).toEqual(["b"]);
  });

  it("rejects profile names that could leave the profiles directory", async () => {
    const fake = fakeComputer();
    const sessions = createComputerSessions({ transport: fake.transport });
    sessionsList.push(sessions);
    await expect(sessions.acquire("../etc")).rejects.toThrow(/Invalid computer profile/);
    expect(fake.opened).toEqual([]);
  });
});
