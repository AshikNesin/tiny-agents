import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock(
  "../../../apps/web/src/client/lib/sse",
  async () => (await import("../fakes/sse")).sseModule,
);

import {
  onConnectionChange,
  onTasksChanged,
  useBotsStore,
} from "../../../apps/web/src/client/store/bots";
import { chatSessions } from "../../../apps/web/src/client/store/chats";
import { chatView } from "../../../apps/web/src/client/lib/chat-session";
import { botStreams, type Bot, type BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { EventsFeedEvent } from "../../../apps/web/src/client/lib/chat-types";
import { FIXED_NOW } from "../../test-clock";
import { ApiFailure, fakeApi } from "../fakes/api";
import { botStream, streamAt } from "../fakes/sse";

function listEntry(id: string, conversationId: string, overrides: Partial<BotListEntry> = {}) {
  return {
    id,
    conversationId,
    name: `Bot ${id}`,
    description: "",
    modelId: "m",
    lastMessagePreview: null,
    lastActivityAt: "2026-10-23T00:00:00.000Z",
    lastReadAt: null,
    unread: false,
    replying: false,
    approvals: 0,
    questions: 0,
    pinnedAt: null,
    isDefault: false,
    ...overrides,
  } satisfies BotListEntry;
}

function bot(conversationId: string, overrides: Partial<Bot> = {}): Bot {
  return {
    id: "b1",
    name: "Bot",
    description: "",
    systemPrompt: "",
    modelId: "m",
    conversationId,
    chatStartedAt: FIXED_NOW,
    lastReadAt: null,
    lastActivityAt: FIXED_NOW,
    lastMessagePreview: null,
    memoryEnabled: true,
    autoReview: false,
    autonomy: "prepare",
    yoloByDefault: false,
    memoryCapturedThrough: null,
    pinnedAt: null,
    isDefault: false,
    browserProfile: "shared",
    browserPlace: null,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    toolPermissions: {},
    skillIds: [],
    connectionIds: [],
    connectionCapabilities: [],
    guestIds: [],
    ...overrides,
  };
}

type ListReply = () => BotListEntry[] | Promise<BotListEntry[]>;

let api: ReturnType<typeof fakeApi>;
let listReplies: ListReply[] = [];

const listRequests = () => api.sent("GET", "/bots");

function nextListAnswers(bots: BotListEntry[]) {
  listReplies.push(() => bots);
}

function nextListFails(message: string) {
  listReplies.push(() => {
    throw new ApiFailure(503, message);
  });
}

function deferredList() {
  let resolve!: (bots: BotListEntry[]) => void;
  const promise = new Promise<BotListEntry[]>((r) => {
    resolve = r;
  });
  listReplies.push(() => promise);
  return resolve;
}

const listsLanded = () => vi.waitFor(() => expect(useBotsStore.getState().loading).toBe(false));

const answersProcessed = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  api = fakeApi();
  listReplies = [];
  api.get("/bots", () => (listReplies.shift() ?? (() => []))());
  api.post("/bots/:id/read", () => bot("7"));
});

afterEach(listsLanded);

describe("bots store — activity feed", () => {
  beforeEach(() => {
    useBotsStore.getState().disconnectActivity();
    useBotsStore.setState({ bots: [listEntry("b1", "7")], loading: false });
  });

  const feed = () => {
    useBotsStore.getState().connectActivity();
    return (event: EventsFeedEvent) => streamAt(botStreams.events).send(event);
  };
  const activity = (
    conversation: string,
    busy: boolean,
    waiting: { approvals?: number; questions?: number } = {},
  ): EventsFeedEvent => ({
    type: "activity",
    conversation,
    busy,
    approvals: waiting.approvals ?? 0,
    questions: waiting.questions ?? 0,
  });

  it("updates the approvals and questions badge while the bot is still replying", () => {
    const onEvent = feed();
    onEvent(activity("7", true, { approvals: 0 }));
    onEvent(activity("7", true, { approvals: 1 }));
    expect(useBotsStore.getState().bots[0]).toMatchObject({ replying: true, approvals: 1 });
    onEvent(activity("7", true, { approvals: 0, questions: 2 }));
    expect(useBotsStore.getState().bots[0]).toMatchObject({ approvals: 0, questions: 2 });
  });

  it("keeps a waiting badge that arrived while an older list request was in flight", async () => {
    const onEvent = feed();
    const answer = deferredList();
    const load = useBotsStore.getState().loadBots();
    onEvent(activity("7", true, { approvals: 1 }));
    expect(useBotsStore.getState().bots[0]).toMatchObject({ replying: true, approvals: 1 });
    answer([listEntry("b1", "7", { lastMessagePreview: "newer preview" })]);
    await load;
    expect(useBotsStore.getState().bots[0]).toMatchObject({
      replying: true,
      approvals: 1,
      lastMessagePreview: "newer preview",
    });
    nextListAnswers([listEntry("b1", "7")]);
    await useBotsStore.getState().loadBots();
    expect(useBotsStore.getState().bots[0]).toMatchObject({ replying: false, approvals: 0 });
  });

  it("keeps a pin and a read mark made while a list request was in flight", async () => {
    const answer = deferredList();
    const load = useBotsStore.getState().loadBots();
    useBotsStore.setState({ bots: [listEntry("b1", "7", { unread: true })] });
    useBotsStore.getState().markRead("b1");
    answer([listEntry("b1", "7", { unread: true })]);
    await load;
    expect(useBotsStore.getState().bots[0]!.unread).toBe(false);
  });

  it("refetches once after a reply ends, and not for a conversation that is nobody's chat", async () => {
    vi.useFakeTimers();
    try {
      const onEvent = feed();
      onEvent(activity("7", true));
      expect(useBotsStore.getState().bots[0]!.replying).toBe(true);
      onEvent(activity("42", false));
      await vi.advanceTimersByTimeAsync(1000);
      expect(listRequests()).toHaveLength(0);
      onEvent(activity("7", false));
      onEvent(activity("7", false));
      expect(useBotsStore.getState().bots[0]!.replying).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      expect(listRequests()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a message posted into a chat as unread without a reload", async () => {
    vi.useFakeTimers();
    try {
      const onEvent = feed();
      onEvent({ type: "chat.posted", conversation: "42" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(listRequests()).toHaveLength(0);
      nextListAnswers([
        listEntry("b1", "7", { unread: true, lastMessagePreview: "**Digest** New items." }),
      ]);
      onEvent({ type: "chat.posted", conversation: "7" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(listRequests()).toHaveLength(1);
      expect(useBotsStore.getState().bots[0]).toMatchObject({ unread: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists a bot that handed-over work created without a reload", async () => {
    vi.useFakeTimers();
    try {
      useBotsStore.setState({ bots: [listEntry("b1", "7")] });
      const onEvent = feed();
      nextListAnswers([listEntry("b1", "7"), listEntry("home", "9", { name: "Home" })]);
      onEvent({ type: "tasks.changed" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(useBotsStore.getState().bots.map((entry) => entry.name)).toEqual(["Bot b1", "Home"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells task lists once at the first change of a burst and once after it", async () => {
    vi.useFakeTimers();
    try {
      const onEvent = feed();
      let told = 0;
      const off = onTasksChanged(() => (told += 1));
      onEvent({ type: "tasks.changed" });
      expect(told).toBe(1);
      onEvent({ type: "tasks.changed" });
      onEvent({ type: "tasks.changed" });
      onEvent({ type: "tasks.changed" });
      expect(told).toBe(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(told).toBe(2);
      onEvent({ type: "tasks.changed" });
      expect(told).toBe(3);
      await vi.advanceTimersByTimeAsync(1000);
      expect(told).toBe(3);
      off();
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks who is replying from the feed's opening snapshot", () => {
    useBotsStore.setState({ bots: [listEntry("b1", "7"), listEntry("b2", "8")] });
    const onEvent = feed();
    onEvent({ type: "activity", busy: ["8"] });
    expect(useBotsStore.getState().bots.map((bot) => bot.replying)).toEqual([false, true]);
  });

  it("keeps MCP connection status from the same feed and tells subscribers", () => {
    const onEvent = feed();
    const seen: unknown[] = [];
    const off = onConnectionChange((change) => seen.push(change));
    onEvent({ type: "connection", id: "c1", status: "connected" });
    onEvent({ type: "connection", id: "c2", status: "error", error: "refused" });
    expect(useBotsStore.getState().connections).toEqual({
      c1: { status: "connected" },
      c2: { status: "error", error: "refused" },
    });
    expect(seen).toHaveLength(2);
    off();
    onEvent({ type: "connection", id: "c1", status: "connecting" });
    expect(seen).toHaveLength(2);
  });
});

describe("bots store — full bots", () => {
  beforeEach(() => {
    useBotsStore.setState({ fullBots: {}, bots: [listEntry("b1", "7")] });
    chatSessions.store.setState({ sessions: {} });
  });
  afterEach(() => chatSessions.drop("b1"));

  const row = (conversationId: string) => bot(conversationId);

  function openChat(text: string) {
    chatSessions.open("b1", null);
    botStream("b1").send({
      type: "snapshot",
      state: {
        messages: [{ id: "e1", role: "user", text, status: "done", createdAt: 1 }],
        busy: false,
        queued: [],
      },
    });
  }

  it("loads a full bot once and serves it from the cache until asked for a fresh one", async () => {
    api.get("/bots/:id", () => row("7"));
    const first = await useBotsStore.getState().loadBot("b1");
    expect(first).toEqual(row("7"));
    expect(await useBotsStore.getState().loadBot("b1")).toBe(first);
    expect(api.sent("GET", "/bots/b1")).toHaveLength(1);
    await useBotsStore.getState().loadBot("b1", { fresh: true });
    expect(api.sent("GET", "/bots/b1")).toHaveLength(2);
    const saved = { ...row("7"), name: "Renamed" };
    useBotsStore.getState().adoptBot(saved);
    expect(await useBotsStore.getState().loadBot("b1")).toBe(saved);
  });

  it("adopting a row keeps the chat on the same conversation and refreshes the list", async () => {
    useBotsStore.getState().adoptBot(row("7"));
    openChat("still here");
    useBotsStore.getState().adoptBot({ ...row("7"), name: "Renamed" });
    expect(chatSessions.store.getState().sessions.b1!.messages).toHaveLength(1);
    expect(botStream("b1").isOpen).toBe(true);
    await listsLanded();
    expect(listRequests()).toHaveLength(2);
  });

  it("adopting a bot on a new conversation drops the cached transcript first", async () => {
    useBotsStore.getState().adoptBot(row("7"));
    openChat("old conversation");
    useBotsStore.getState().adoptBot(row("8"));
    expect(chatSessions.store.getState().sessions.b1).toBeUndefined();
    expect(botStream("b1").isOpen).toBe(false);
    expect(useBotsStore.getState().fullBots.b1!.conversationId).toBe("8");
    await listsLanded();
    expect(listRequests()).toHaveLength(2);
  });

  it("stops calling the chat live when the server refuses its stream", () => {
    openChat("hello");
    const health = () => chatView(chatSessions.store.getState().sessions.b1!).health;
    expect(health()).toBe("live");

    botStream("b1").refuse(404);

    expect(health()).toBe("reconnecting");
  });
});

describe("bots store — loadBots resolves with the landed list (issue #119)", () => {
  beforeEach(() => {
    useBotsStore.getState().disconnectActivity();
    useBotsStore.setState({ bots: [], loading: false });
  });

  it("resolves an unopposed load with its own list", async () => {
    const own = [listEntry("b1", "7")];
    nextListAnswers(own);
    const list = await useBotsStore.getState().loadBots();
    expect(list).toEqual(own);
  });

  it("resolves a superseded load with the newer request's list, not a stale snapshot", async () => {
    const answerFirst = deferredList();
    const pageLoad = useBotsStore.getState().loadBots();
    const newest = [listEntry("b1", "7")];
    nextListAnswers(newest);
    await useBotsStore.getState().loadBots();
    answerFirst([]);
    await expect(pageLoad).resolves.toEqual(newest);
  });

  it("rejects a superseded load when the newest request fails", async () => {
    const answerFirst = deferredList();
    const pageLoad = useBotsStore.getState().loadBots();
    nextListFails("network down");
    await expect(useBotsStore.getState().loadBots()).rejects.toThrow("network down");
    answerFirst([]);
    await expect(pageLoad).rejects.toThrow("network down");
  });

  it("joins a load already on its way instead of asking the server twice", async () => {
    const answer = deferredList();
    const shell = useBotsStore.getState().loadBots({ join: true });
    const again = useBotsStore.getState().loadBots({ join: true });
    const list = [listEntry("b1", "7")];
    answer(list);

    await expect(shell).resolves.toEqual(list);
    await expect(again).resolves.toEqual(list);
    expect(listRequests()).toHaveLength(1);
  });

  it("resolves the page's load across three overlapping generations (prod repro)", async () => {
    const answerGen1 = deferredList();
    const answerGen2 = deferredList();
    const pageLoad = useBotsStore.getState().loadBots();
    const middleLoad = useBotsStore.getState().loadBots();
    answerGen1([]);
    await answersProcessed();
    const newest = [listEntry("b1", "7")];
    nextListAnswers(newest);
    await useBotsStore.getState().loadBots();
    answerGen2([]);
    await expect(middleLoad).resolves.toEqual(newest);
    await expect(pageLoad).resolves.toEqual(newest);
  });
});
