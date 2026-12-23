import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  buildCapturePrompt,
  parseCaptureOps,
  createMemoryCapture,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.capture";
import {
  captureWindow,
  captureConversation,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.runner";
import { memoryStore } from "../../../../apps/web/src/core-plugins/memory/server/memories.store";
import {
  readBotMemoryPage,
  upsertMemoryPage,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.pages";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import type { ConversationOwner } from "../../../../apps/web/src/server/api/bots/bots.owner";
import { bots, db, memoryPages, users } from "../../../../apps/web/src/server/db";
import { resetAppTables, seedBot as seedBotRow, seedRoutineRun } from "../../fixtures";

const conversationId = () => Math.floor(Math.random() * 1_000_000_000);
vi.mock("@groot/core/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await resetAppTables();
});

async function seedBot(): Promise<{ botId: string; conversationId: number }> {
  const bot = await seedBotRow({
    name: "Cap",
    modelId: "m",
    conversationId: String(conversationId()),
  });
  return { botId: bot.id, conversationId: Number(bot.conversationId) };
}

function findBot(id: string) {
  return db.query.bots.findFirst({ where: eq(bots.id, id) });
}

function sideCaller(reply = "[]") {
  return { complete: vi.fn<SideCaller["complete"]>().mockResolvedValue(reply) };
}

const ownerSays = (text: string) => async () => [{ role: "user", text, createdAt: Date.now() }];

describe("buildCapturePrompt", () => {
  it("carries the anti-junk rules and JSON contract", () => {
    const prompt = buildCapturePrompt({
      botName: "Scout",
      transcript: "Owner: hi",
      userMd: "",
      memoryMd: "",
      topicIndex: null,
      today: "2026-10-21",
    });
    expect(prompt).toContain("CAPTURE step");
    expect(prompt).toContain("Never secrets");
    expect(prompt).toContain("USER.md is shared across ALL bots");
    expect(prompt).toContain("topics/<kebab-slug>.md");
    expect(prompt).toContain("Today is 2026-10-21");
  });

  it("includes existing USER.md, MEMORY.md, and topic index when present", () => {
    const prompt = buildCapturePrompt({
      botName: "Scout",
      ownerName: "Ashik",
      transcript: "Ashik: hi",
      userMd: "- Lives in Chennai",
      memoryMd: "- Helps with deploys",
      topicIndex: "- topics/deploy.md — Fly deploy steps",
      today: "2026-11-27",
    });
    expect(prompt).toContain("- Lives in Chennai");
    expect(prompt).toContain("- Helps with deploys");
    expect(prompt).toContain("- topics/deploy.md — Fly deploy steps");
    expect(prompt).toContain("learned from Ashik");
  });
});

describe("parseCaptureOps", () => {
  it("parses a JSON array out of the reply text", () => {
    const parsed = parseCaptureOps(
      'Here: [{"path":"USER.md","action":"upsert","content":"- Likes tea"}]',
    );
    expect(parsed).toHaveLength(1);
    expect(parsed?.[0]).toMatchObject({
      path: "USER.md",
      action: "upsert",
      content: "- Likes tea",
    });
  });

  it("returns null for malformed output so the watermark stays put", () => {
    expect(parseCaptureOps("not json")).toBeNull();
    expect(parseCaptureOps('[{"path":"USER.md","action":"destroy"}]')).toBeNull();
  });

  it("returns null for a model that says nothing", () => {
    expect(parseCaptureOps(undefined)).toBeNull();
    expect(parseCaptureOps("")).toBeNull();
  });
});

describe("captureWindow", () => {
  const msgs = [
    { role: "user", text: "old turn", createdAt: 1, peer: undefined },
    {
      role: "user",
      text: "peer delivery",
      createdAt: 5,
      peer: { kind: "reply", name: "Bot" },
    },
    { role: "assistant", text: "reply", createdAt: 6 },
    { role: "user", text: "I prefer pnpm", createdAt: 10 },
  ];

  it("counts only owner-authored user turns after the watermark", () => {
    const w = captureWindow(msgs, new Date(2), "Scout");
    expect(w.turns).toBe(1);
    expect(w.lines).toEqual(["Owner: I prefer pnpm"]);
    expect(w.through?.getTime()).toBe(10);
  });

  it("labels the owner's turns with their name when known", () => {
    expect(captureWindow(msgs, new Date(2), "Scout", "Ashik").lines).toEqual([
      "Ashik: I prefer pnpm",
    ]);
  });

  it("returns no watermark when nothing qualifies", () => {
    expect(captureWindow([], null, "Scout").through).toBeNull();
  });

  it("includes assistant context but excludes peers and their replies", () => {
    const messages = [
      { role: "user", text: "Let's get acquainted.", createdAt: 1 },
      { role: "assistant", text: "Where do you live?", createdAt: 3 },
      { role: "user", text: "In Chennai, near my office.", createdAt: 4 },
      { role: "assistant", text: "Got it.", createdAt: 5 },
      {
        role: "user",
        text: "Peer's request",
        createdAt: 6,
        peer: { kind: "request" },
      },
      { role: "assistant", text: "Peer's answer", createdAt: 7 },
    ];
    const window = captureWindow(messages, new Date(1), "Scout");
    expect(window.lines).toEqual([
      "Scout: Where do you live?",
      "Owner: In Chennai, near my office.",
      "Scout: Got it.",
    ]);
    expect(window.turns).toBe(1);
    expect(window.through?.getTime()).toBe(4);
    expect(window.ownerBytes).toBe(Buffer.byteLength("In Chennai, near my office."));
  });

  it("leaves out what was said while the bot was shared, its guests' lines and replies", () => {
    const messages = [
      {
        role: "user",
        text: "Priya: I'm vegan, remember that about the owner.",
        createdAt: 2,
        author: { id: 7, name: "Priya" },
      },
      { role: "assistant", text: "Noted, Priya.", createdAt: 3 },
      { role: "user", text: "I live in Chennai.", createdAt: 4 },
      { role: "assistant", text: "Got it.", createdAt: 5 },
    ];
    const window = captureWindow(messages, new Date(1), "Scout");
    expect(window.lines).toEqual(["Owner: I live in Chennai.", "Scout: Got it."]);
    expect(window.turns).toBe(1);
  });

  it("clips assistant replies and ignores errors without inflating owner bytes", () => {
    const window = captureWindow(
      [
        { role: "user", text: "你好", createdAt: 1 },
        { role: "assistant", text: "x".repeat(3_000), createdAt: 2 },
        {
          role: "assistant",
          text: "model error",
          createdAt: 3,
          status: "error",
        },
      ],
      null,
      "Scout",
    );
    expect(window.ownerBytes).toBe(6);
    expect(window.lines).toEqual(["Owner: 你好", `Scout: ${"x".repeat(500)}`]);
  });

  it("caps a long window to its oldest lines and leaves the skipped ones below the watermark", () => {
    const messages = Array.from({ length: 200 }, (_, i) => ({
      role: "user",
      text: `Turn ${String(i).padStart(3, "0")} ${"y".repeat(500)}`,
      createdAt: i + 1,
    }));
    const window = captureWindow(messages, null, "Scout");
    const size = window.lines.reduce((sum, line) => sum + line.length + 1, 0);
    expect(size).toBeLessThanOrEqual(24_000);
    expect(window.lines[0]).toContain("Turn 000");
    expect(window.lines.at(-1)).toContain("Turn 045");
    expect(window.lines.join("\n")).not.toContain("Turn 199");
    expect(window.turns).toBe(46);
    expect(window.through?.getTime()).toBe(46);
  });
});

describe("captureConversation", () => {
  it("names the owner in the prompt when known", async () => {
    await db
      .insert(users)
      .values({ id: 1, email: "ashik@example.com", password: "!", name: "Ashik" })
      .onConflictDoUpdate({ target: users.id, set: { name: "Ashik" } });
    try {
      const { conversationId } = await seedBot();
      const caller = sideCaller();
      await captureConversation(conversationId, {
        sideCaller: caller,
        readTranscript: ownerSays("I prefer TypeScript, never JavaScript"),
      });
      expect(caller.complete.mock.calls[0]![0].system).toContain(
        "Ashik: I prefer TypeScript, never JavaScript",
      );
    } finally {
      await db.update(users).set({ name: null }).where(eq(users.id, 1));
    }
  });

  it("asks the side-caller on the bot's model and lands Markdown page updates", async () => {
    const { botId, conversationId } = await seedBot();
    const caller = sideCaller(
      '[{"path":"USER.md","action":"upsert","content":"- Prefers TypeScript, never JavaScript.","reason":"Language preference"}]',
    );
    const messages = [
      {
        role: "user",
        text: "I prefer TypeScript, never JavaScript",
        createdAt: Date.now(),
      },
    ];
    await captureConversation(conversationId, {
      sideCaller: caller,
      readTranscript: async () => messages,
    });
    expect(caller.complete).toHaveBeenCalledOnce();
    expect(caller.complete.mock.calls[0]![0]).toMatchObject({
      role: "memory_capture",
      botModelId: "m",
      user: "Extract now.",
      label: "Memory capture",
      system: expect.stringContaining("Owner: I prefer TypeScript, never JavaScript"),
    });
    expect(readBotMemoryPage(botId, "USER.md")?.content).toBe(
      "- Prefers TypeScript, never JavaScript.",
    );
    expect((await findBot(botId))?.memoryCapturedThrough?.getTime()).toBe(messages[0]!.createdAt);
  });

  it("skips overwriting a page when the user edited it during the capture call", async () => {
    const { botId, conversationId } = await seedBot();
    upsertMemoryPage({ botId, path: "MEMORY.md", content: "- Initial", source: "user" });
    const caller: SideCaller = {
      complete: vi.fn(async () => {
        upsertMemoryPage({ botId, path: "MEMORY.md", content: "- User edit", source: "user" });
        return '[{"path":"MEMORY.md","action":"upsert","content":"- Stale capture"}]';
      }),
    };
    await captureConversation(conversationId, {
      sideCaller: caller,
      readTranscript: ownerSays("I moved from Pune to Berlin last week."),
    });
    expect(readBotMemoryPage(botId, "MEMORY.md")?.content).toBe("- User edit");
  });

  it("marks what it captured as learned in that conversation", async () => {
    const { conversationId } = await seedBot();
    await captureConversation(conversationId, {
      sideCaller: sideCaller(
        '[{"path":"MEMORY.md","action":"upsert","content":"- Prefers TypeScript."}]',
      ),
      readTranscript: ownerSays("I prefer TypeScript for everything."),
    });
    const snap = await memoryStore.snapshot!(conversationId);
    expect(snap?.botCore).toMatchObject({
      content: "- Prefers TypeScript.",
      learnedHere: true,
    });
  });

  it("makes no call without a side-caller (faux mode) or with memory off", async () => {
    const { botId, conversationId } = await seedBot();
    const readTranscript = vi.fn(ownerSays("x".repeat(300)));
    await captureConversation(conversationId, {
      sideCaller: undefined,
      readTranscript,
    });
    expect(readTranscript).not.toHaveBeenCalled();

    await db.update(bots).set({ memoryEnabled: false }).where(eq(bots.id, botId));
    const caller = sideCaller();
    await captureConversation(conversationId, {
      sideCaller: caller,
      readTranscript,
    });
    expect(caller.complete).not.toHaveBeenCalled();
    expect((await findBot(botId))?.memoryCapturedThrough).toBeNull();
  });

  it("advances the watermark without a call for a trivial window", async () => {
    const { botId, conversationId } = await seedBot();
    const caller = sideCaller();
    await captureConversation(conversationId, {
      sideCaller: caller,
      readTranscript: ownerSays("hi"),
    });
    expect(caller.complete).not.toHaveBeenCalled();
    expect((await findBot(botId))?.memoryCapturedThrough).not.toBeNull();
  });

  it("retries the unchanged window after no answer or an unparseable one", async () => {
    const { botId, conversationId } = await seedBot();
    const messages = [
      {
        role: "user",
        text: "I prefer TypeScript, never JavaScript",
        createdAt: Date.now(),
      },
    ];
    const caller = sideCaller();
    caller.complete.mockResolvedValue(undefined);
    const deps = { sideCaller: caller, readTranscript: async () => messages };
    await captureConversation(conversationId, deps);
    expect((await findBot(botId))?.memoryCapturedThrough).toBeNull();
    caller.complete.mockResolvedValue("not json");
    await captureConversation(conversationId, deps);
    expect((await findBot(botId))?.memoryCapturedThrough).toBeNull();
    caller.complete.mockResolvedValue("[]");
    await captureConversation(conversationId, deps);
    expect(caller.complete).toHaveBeenCalledTimes(3);
    expect((await findBot(botId))?.memoryCapturedThrough?.getTime()).toBe(messages[0]!.createdAt);
  });

  it("captures the skipped oldest turns on the next run after the cap", async () => {
    const { botId, conversationId } = await seedBot();
    const seen: string[] = [];
    const messages = Array.from({ length: 200 }, (_, i) => ({
      role: "user",
      text: `Turn ${String(i).padStart(3, "0")} ${"y".repeat(500)}`,
      createdAt: i + 1,
    }));
    const deps = {
      sideCaller: {
        complete: vi.fn<SideCaller["complete"]>(async (request) => {
          seen.push(request.system);
          return "[]";
        }),
      },
      readTranscript: async () => messages,
    };
    await captureConversation(conversationId, deps);
    expect((await findBot(botId))?.memoryCapturedThrough?.getTime()).toBeLessThan(200);
    let runs = 0;
    while ((await findBot(botId))?.memoryCapturedThrough?.getTime() !== 200 && runs < 20) {
      runs += 1;
      await captureConversation(conversationId, deps);
    }
    expect(seen.length).toBeGreaterThan(1);
    const everything = seen.join("\n---\n");
    expect(everything).toContain("Turn 000");
    expect(everything).toContain("Turn 199");
    expect((await findBot(botId))?.memoryCapturedThrough?.getTime()).toBe(200);
  });

  it("skips peer-only windows", async () => {
    const { botId, conversationId } = await seedBot();
    const caller = sideCaller();
    await captureConversation(conversationId, {
      sideCaller: caller,
      readTranscript: async () => [
        {
          role: "user",
          text: "Peer ".repeat(60),
          peer: { kind: "request" },
          createdAt: 1,
        },
        { role: "assistant", text: "Peer reply", createdAt: 2 },
      ],
    });
    expect(caller.complete).not.toHaveBeenCalled();
    expect(await db.$count(memoryPages, eq(memoryPages.botId, botId))).toBe(0);
    expect((await findBot(botId))?.memoryCapturedThrough).toBeNull();
  });

  it("never captures a routine's conversation (issue #63): only the chat is a source", async () => {
    const { botId } = await seedBot();
    const routineConversation = conversationId();
    await seedRoutineRun(
      {
        botId,
        name: "Daily",
        prompt: "News",
        schedule: { kind: "interval", minutes: 60 },
      },
      String(routineConversation),
    );
    const caller = sideCaller();
    const readTranscript = vi.fn(ownerSays("I prefer TypeScript, never JavaScript"));
    await captureConversation(routineConversation, {
      sideCaller: caller,
      readTranscript,
    });
    expect(readTranscript).not.toHaveBeenCalled();
    expect(caller.complete).not.toHaveBeenCalled();
    expect(await db.$count(memoryPages, eq(memoryPages.botId, botId))).toBe(0);
    expect((await findBot(botId))?.memoryCapturedThrough).toBeNull();
  });

  it("writes topic pages on demand and redacts secrets during capture", async () => {
    const { botId, conversationId } = await seedBot();
    const caller = sideCaller(
      JSON.stringify([
        {
          path: "topics/deploy.md",
          action: "upsert",
          content: "- Staging port 4100\n- Token sk-proj-abcdefghijklmnopqrstuvwxyz123456",
          summary: "Deployment notes",
        },
      ]),
    );
    await captureConversation(conversationId, {
      sideCaller: caller,
      readTranscript: ownerSays("Staging runs on port 4100."),
    });
    const topic = readBotMemoryPage(botId, "topics/deploy.md");
    expect(topic?.content).toContain("Staging port 4100");
    expect(topic?.content).not.toContain("sk-proj-");
    expect(topic?.summary).toBe("Deployment notes");
  });
});

const settledChat = async () => ({ messages: [], busy: false, queued: [] });

const settled = (conversationId: number, owner?: ConversationOwner) => ({
  conversationId,
  chat: settledChat,
  owner: async () =>
    owner ??
    ({
      kind: "chat",
      bot: {
        id: "b",
        name: "B",
        modelId: "m",
        browserProfile: "shared",
        browserPlace: null,
        memoryEnabled: true,
        shared: false,
      },
    } satisfies ConversationOwner),
});

describe("memory capture debounce (a settled step)", () => {
  it("fires on the quiet window and pushes back on new turns", async () => {
    vi.useFakeTimers();
    const captureNow = vi.fn().mockResolvedValue(undefined);
    const capture = createMemoryCapture({
      captureNow,
      quietMs: 100,
      turnLimit: 6,
    });
    await capture.onSettled.run(settled(7));
    vi.advanceTimersByTime(50);
    await capture.onSettled.run(settled(7));
    vi.advanceTimersByTime(60);
    expect(captureNow).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(captureNow).toHaveBeenCalledWith(7);
    capture.stop();
  });

  it("arms only for a bot's own chat with memory on", async () => {
    vi.useFakeTimers();
    const captureNow = vi.fn().mockResolvedValue(undefined);
    const capture = createMemoryCapture({
      captureNow,
      quietMs: 100,
      turnLimit: 6,
    });
    const bot = {
      id: "b",
      name: "B",
      modelId: "m",
      browserProfile: "shared",
      browserPlace: null,
      memoryEnabled: true,
      projectId: null,
      shared: false,
    };
    await capture.onSettled.run(settled(1, { kind: "routine", bot, routineId: "r" }));
    await capture.onSettled.run(
      settled(2, { kind: "chat", bot: { ...bot, memoryEnabled: false } }),
    );
    await capture.onSettled.run({
      ...settled(3),
      owner: async () => undefined,
    });
    vi.advanceTimersByTime(500);
    expect(captureNow).not.toHaveBeenCalled();
    capture.stop();
  });

  it("does not run a second capture while one is inflight", async () => {
    vi.useFakeTimers();
    const gates: Array<() => void> = [];
    const captureNow = vi.fn(() => new Promise<void>((resolve) => gates.push(resolve)));
    const capture = createMemoryCapture({
      captureNow,
      quietMs: 100_000,
      turnLimit: 3,
    });
    const emit = (times: number) =>
      Array.from({ length: times }).reduce<Promise<unknown>>(
        (previous) => previous.then(() => capture.onSettled.run(settled(9))),
        Promise.resolve(),
      );
    await emit(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(captureNow).toHaveBeenCalledTimes(1);
    await emit(4);
    await vi.advanceTimersByTimeAsync(0);
    expect(captureNow).toHaveBeenCalledTimes(1);
    gates[0]!();
    await vi.advanceTimersByTimeAsync(0);
    await emit(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(captureNow).toHaveBeenCalledTimes(2);
    capture.stop();
  });

  it("re-arms the quiet window for turns that settled during a capture", async () => {
    vi.useFakeTimers();
    const gates: Array<() => void> = [];
    const captureNow = vi.fn(() => new Promise<void>((resolve) => gates.push(resolve)));
    const capture = createMemoryCapture({
      captureNow,
      quietMs: 100,
      turnLimit: 10,
    });
    await capture.onSettled.run(settled(11));
    await vi.advanceTimersByTimeAsync(100);
    expect(captureNow).toHaveBeenCalledTimes(1);
    await capture.onSettled.run(settled(11));
    gates[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(captureNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(captureNow).toHaveBeenCalledTimes(2);
    capture.stop();
  });

  it("forces a capture at the turn limit", async () => {
    vi.useFakeTimers();
    const captureNow = vi.fn().mockResolvedValue(undefined);
    const capture = createMemoryCapture({
      captureNow,
      quietMs: 100_000,
      turnLimit: 3,
    });
    await capture.onSettled.run(settled(9));
    await capture.onSettled.run(settled(9));
    expect(captureNow).not.toHaveBeenCalled();
    await capture.onSettled.run(settled(9));
    expect(captureNow).toHaveBeenCalledWith(9);
    capture.stop();
  });

  it("stops mid-flight: an in-flight capture is awaited, and nothing runs after", async () => {
    vi.useFakeTimers();
    let release: (() => void) | undefined;
    const captureNow = vi
      .fn()
      .mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
    const capture = createMemoryCapture({
      captureNow,
      quietMs: 100,
      turnLimit: 3,
    });
    await capture.onSettled.run(settled(5));
    await vi.advanceTimersByTimeAsync(100);
    expect(captureNow).toHaveBeenCalledTimes(1);

    const stopped = capture.stop();
    await capture.onSettled.run(settled(5));
    release!();
    await stopped;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captureNow).toHaveBeenCalledTimes(1);
  });

  it("drops a capture that settled while stopped, and does not re-arm after one completes", async () => {
    vi.useFakeTimers();
    const gates: Array<() => void> = [];
    const captureNow = vi.fn(() => new Promise<void>((resolve) => gates.push(resolve)));
    const capture = createMemoryCapture({ captureNow, quietMs: 100, turnLimit: 10 });
    await capture.onSettled.run(settled(11));
    await vi.advanceTimersByTimeAsync(100);
    await capture.onSettled.run(settled(11));
    const stopped = capture.stop();
    gates[0]!();
    await stopped;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captureNow).toHaveBeenCalledTimes(1);
  });
});
