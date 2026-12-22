import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
} from "@groot/core/notification/notification.settings";
import type { Notification } from "@groot/core/notification/notifier";
import { registerRedactor } from "@groot/core/notification/scrub";
import type { ChatMessage, FinishedReply, WaitEvent } from "@tiny-agents/agent";
import { secretRedactor } from "../../../../packages/agent/src/redact";
import { STOPPED_BEFORE_REPLY } from "../../../../packages/agent/src/transcript";
import { watchBot } from "../../../../apps/web/src/server/api/bots/bots.viewers";
import { conversationOwner } from "../../../../apps/web/src/server/api/bots/bots.owner";
import {
  notifyRoutineRun,
  notifyVaultAlert,
  runNotificationsStep,
  startNotifications,
  type Notifier,
  type NotificationsWiring,
} from "../../../../apps/web/src/server/api/notifications/notifications.wiring";
import { db, tasks } from "../../../../apps/web/src/server/db";
import { createFakeRuntime, resetAppTables, seedBot, seedRoutineRun, until } from "../../fixtures";

const CONVERSATION = 4242;

type Reply = FinishedReply & { quiet?: true };

const asMessage = (reply: Reply, index: number): ChatMessage => ({
  id: `a${index}`,
  role: "assistant",
  text: reply.text,
  status: reply.error !== undefined ? "error" : "done",
  ...(reply.error !== undefined ? { error: reply.error } : {}),
  ...(reply.sent ? { sent: reply.sent } : {}),
  ...(reply.quiet ? { quiet: reply.quiet } : {}),
  createdAt: reply.createdAt,
});

function fakeRuntime() {
  const fake = createFakeRuntime();
  const starts = new Map<number, number>();
  let messages: ChatMessage[] = [];
  return Object.assign(fake, {
    setReplies: (next: Reply[]) => {
      messages = next.map(asMessage);
    },
    setMessages: (next: ChatMessage[]) => {
      messages = next;
    },
    wait: (event: WaitEvent) => fake.emitWait(event),
    activity: (busy: boolean, conversation = CONVERSATION) => {
      if (busy) {
        if (!starts.has(conversation)) starts.set(conversation, Date.now());
        return;
      }
      const startedAt = starts.get(conversation);
      starts.delete(conversation);
      void runNotificationsStep(lastNotifier!).run({
        conversationId: conversation,
        chat: async () => ({ messages, busy: false, queued: [] }),
        owner: () => conversationOwner(conversation),
        ...(startedAt !== undefined ? { startedAt } : {}),
      });
    },
  });
}

let lastNotifier: Notifier | undefined;

function fakeNotifier(settings: Partial<NotificationSettings> = {}) {
  const sent: Notification[] = [];
  const cancelled: string[] = [];
  lastNotifier = {
    notify: vi.fn((n: Notification) => {
      sent.push(n);
    }),
    cancel: vi.fn((key: string) => {
      cancelled.push(key);
    }),
    getSettings: async () => ({ ...DEFAULT_NOTIFICATION_SETTINGS, ...settings }),
    defineEvents: vi.fn(),
  };
  return { ...lastNotifier, sent, cancelled };
}

const settle = () => new Promise((r) => setTimeout(r, 50));

let botId: string;
let wiring: NotificationsWiring | undefined;

beforeEach(async () => {
  await resetAppTables();
  botId = (await seedBot({ name: "Ops bot", conversationId: String(CONVERSATION) })).id;
});

afterEach(async () => {
  wiring?.stop();
  wiring = undefined;
  vi.useRealTimers();
  await resetAppTables();
});

describe("needs-input notifications", () => {
  it("push a task's question with a link to the task, and no buttons on its approvals", async () => {
    const [task] = await db
      .insert(tasks)
      .values({ title: "Book my flight", botId, conversationId: "5151" })
      .returning();
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);

    runtime.wait({ kind: "question", change: "added", conversation: 5151, task: 3 });
    runtime.wait({
      kind: "approval",
      change: "added",
      conversation: 5151,
      task: 4,
      tool: "run_command",
    });

    await until(() => notifier.sent.length === 2, "both task notifications");
    expect(notifier.sent.map((n) => [n.event, n.title, n.path, n.actions])).toEqual([
      ["question.asked", "❓ Ops bot has a question", `/tasks/${task!.id}`, undefined],
      ["approval.requested", "✋ Ops bot needs approval", `/tasks/${task!.id}`, undefined],
    ]);
  });

  it("push an approval with the bot and tool, and cancel it once answered", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    runtime.wait({
      kind: "approval",
      change: "added",
      conversation: CONVERSATION,
      task: 17,
      tool: "run_command",
    });
    await until(() => notifier.sent.length === 1, "approval push");
    expect(notifier.sent[0]).toMatchObject({
      event: "approval.requested",
      category: "needs_input",
      title: "✋ Ops bot needs approval",
      message: "Wants to run run_command. Open the chat to approve or deny.",
      path: `/chats/${botId}?focus=approval%3A17`,
      priority: 1,
      dedupeKey: `approval:${CONVERSATION}:17`,
      botId,
      coalesce: expect.objectContaining({ key: `needs:${CONVERSATION}` }),
    });
    const summary = notifier.sent[0].coalesce!.summarize([
      notifier.sent[0],
      { ...notifier.sent[0], event: "question.asked" },
    ]);
    expect(summary).toEqual({
      title: "✋ Ops bot needs you",
      message: "1 approval and 1 question waiting. Open the chat to answer.",
    });

    runtime.wait({ kind: "approval", change: "removed", conversation: CONVERSATION, task: 17 });
    expect(notifier.cancelled).toEqual([`approval:${CONVERSATION}:17`]);
  });

  it("push a question with a scrubbed preview", async () => {
    const unregister = registerRedactor((text) =>
      text.replaceAll("s3cr3t-vault-value", "[redacted]"),
    );
    try {
      const runtime = fakeRuntime();
      const notifier = fakeNotifier();
      wiring = startNotifications(runtime, notifier);
      runtime.wait({
        kind: "question",
        change: "added",
        conversation: CONVERSATION,
        task: 3,
        tool: "ask_owner",
        preview:
          "Should I log in to https://bank.example with s3cr3t-vault-value as the password now?",
      });
      await until(() => notifier.sent.length === 1, "question push");
      const [question] = notifier.sent;
      expect(question.event).toBe("question.asked");
      expect(question.message).not.toContain("s3cr3t");
      expect(question.message).not.toContain("bank.example");
      expect([...question.message].length).toBeLessThanOrEqual(200);
    } finally {
      unregister();
    }
  });

  it("name the vault item and host of a vault approval, expiring with it", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    runtime.wait({
      kind: "approval",
      change: "added",
      conversation: CONVERSATION,
      task: 21,
      tool: "browser_fill",
      subject: "GitHub login on github.com",
      expiresAt: Date.now() + 600_000,
    });
    await until(() => notifier.sent.length === 1, "vault approval push");
    expect(notifier.sent[0]).toMatchObject({
      event: "approval.requested",
      message:
        "Wants to use GitHub login on github.com (browser_fill). Open the chat to approve or deny.",
    });
    expect(notifier.sent[0].ttlSeconds).toBeGreaterThan(590);
    expect(notifier.sent[0].ttlSeconds).toBeLessThanOrEqual(600);
  });

  it("give approvals the chat card's buttons, and nothing else any", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    const base = { kind: "approval", change: "added", conversation: CONVERSATION } as const;
    runtime.wait({ ...base, task: 1, tool: "run_command" });
    runtime.wait({ ...base, task: 2, tool: "browser_fill", vault: { grantable: true } });
    runtime.wait({ ...base, task: 3, tool: "use_secret", vault: { grantable: false } });
    runtime.wait({ ...base, task: 4, tool: "request_credentials", subject: "Bank" });
    runtime.wait({ ...base, task: 5, tool: "computer_request_takeover" });
    runtime.wait({ ...base, kind: "question", task: 6, tool: "ask_owner" });
    await until(() => notifier.sent.length === 6, "six pushes");
    const byTask = (task: number) =>
      notifier.sent.find((n) => n.dedupeKey.endsWith(`:${task}`))?.actions;
    expect(byTask(1)).toEqual({ kind: "tool", botId, taskId: 1, tool: "run_command" });
    expect(byTask(2)).toEqual({
      kind: "vault",
      botId,
      taskId: 2,
      tool: "browser_fill",
      grantable: true,
    });
    expect(byTask(3)).toMatchObject({ kind: "vault", grantable: false });
    expect([byTask(4), byTask(5), byTask(6)]).toEqual([undefined, undefined, undefined]);
  });

  it("send an approval's reminder under its tag, with the same buttons", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ reminderMinutes: 1 });
    wiring = startNotifications(runtime, notifier);
    runtime.wait({
      kind: "approval",
      change: "added",
      conversation: CONVERSATION,
      task: 8,
      tool: "run_command",
    });
    await until(() => notifier.sent.length === 1, "approval push");
    await vi.advanceTimersByTimeAsync(60_000);
    await until(() => notifier.sent.length === 2, "reminder");
    expect(notifier.sent[1]).toMatchObject({
      event: "input.reminder",
      tag: `approval:${CONVERSATION}:8`,
      actions: { kind: "tool", botId, taskId: 8, tool: "run_command" },
    });
  });

  it("push a credential request to its vault page, with no reminder past its expiry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ reminderMinutes: 15 });
    wiring = startNotifications(runtime, notifier);
    runtime.wait({
      kind: "approval",
      change: "added",
      conversation: CONVERSATION,
      task: 33,
      tool: "request_credentials",
      subject: "Sign in to Acme on acme.example",
      expiresAt: Date.now() + 600_000,
    });
    await until(() => notifier.sent.length === 1, "credential push");
    expect(notifier.sent[0]).toMatchObject({
      event: "credential.requested",
      category: "needs_input",
      title: "🔑 Ops bot: sign-in needed",
      message: "Sign in to Acme on acme.example. Open the request to fill it in.",
      path: "/vault/requests/33",
      priority: 1,
      dedupeKey: `approval:${CONVERSATION}:33`,
    });
    await settle();
    vi.advanceTimersByTime(30 * 60_000);
    await settle();
    expect(notifier.sent).toHaveLength(1);
  });

  it("scrub values the vault resolved from every push", async () => {
    secretRedactor.register("tr0ub4dor-and-3-horses");
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    runtime.wait({
      kind: "question",
      change: "added",
      conversation: CONVERSATION,
      task: 5,
      preview: "Is tr0ub4dor-and-3-horses still the right password for the staging admin page?",
    });
    await until(() => notifier.sent.length === 1, "question push");
    expect(notifier.sent[0].message).not.toContain("tr0ub4dor");
    expect(notifier.sent[0].message).toContain("[vault]");
  });

  it("send one reminder for a request still waiting", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ reminderMinutes: 15 });
    wiring = startNotifications(runtime, notifier);
    const added = {
      kind: "approval" as const,
      change: "added" as const,
      conversation: CONVERSATION,
      task: 9,
      tool: "send_email",
    };
    runtime.wait(added);
    await until(() => notifier.sent.length === 1, "approval push");
    await settle();
    runtime.wait(added);
    await settle();
    vi.advanceTimersByTime(15 * 60_000);
    await until(() => notifier.sent.some((n) => n.event === "input.reminder"), "reminder");
    vi.advanceTimersByTime(60 * 60_000);
    await settle();
    expect(notifier.sent.filter((n) => n.event === "input.reminder")).toEqual([
      expect.objectContaining({
        title: "⏰ Ops bot is still waiting",
        dedupeKey: `reminder:approval:${CONVERSATION}:9`,
      }),
    ]);
  });

  it("send no reminder once answered", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ reminderMinutes: 15 });
    wiring = startNotifications(runtime, notifier);
    runtime.wait({ kind: "question", change: "added", conversation: CONVERSATION, task: 4 });
    await until(() => notifier.sent.length === 1, "question push");
    await settle();
    runtime.wait({ kind: "question", change: "removed", conversation: CONVERSATION, task: 4 });
    vi.advanceTimersByTime(20 * 60_000);
    await settle();
    expect(notifier.sent).toHaveLength(1);
  });
});

describe("run notifications", () => {
  it("push a failed reply while nobody watches the chat", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    runtime.activity(true);
    runtime.setReplies([{ text: "", createdAt: Date.now() + 1, error: "429 rate limited" }]);
    runtime.activity(false);
    await until(() => notifier.sent.length === 1, "failed push");
    expect(notifier.sent[0]).toMatchObject({
      event: "run.failed",
      title: "⚠️ Ops bot: reply failed",
      message: "429 rate limited",
      path: `/chats/${botId}`,
    });
  });

  it("push a failure that ended the turn before the bot wrote anything", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    const earlier = Date.now() - 60_000;
    runtime.activity(true);
    runtime.setMessages([
      { id: "u1", role: "user", text: "hello", status: "done", createdAt: earlier },
      asMessage({ text: "Hi there.", createdAt: earlier + 1 }, 1),
      {
        id: "u2",
        role: "user",
        text: "and now?",
        status: "unanswered",
        error: "401 invalid api key",
        createdAt: Date.now() + 1,
      },
    ]);
    runtime.activity(false);
    await until(() => notifier.sent.length === 1, "failed push");
    expect(notifier.sent[0]).toMatchObject({
      event: "run.failed",
      title: "⚠️ Ops bot: reply failed",
      message: "401 invalid api key",
      path: `/chats/${botId}`,
    });
  });

  it("stay quiet when the owner stopped the turn before any reply", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    runtime.activity(true);
    runtime.setMessages([
      {
        id: "u1",
        role: "user",
        text: "never mind",
        status: "unanswered",
        error: STOPPED_BEFORE_REPLY,
        createdAt: Date.now() + 1,
      },
    ]);
    runtime.activity(false);
    await settle();
    expect(notifier.sent).toHaveLength(0);
  });

  it("stay quiet while the chat is open", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    const unwatch = watchBot(botId);
    try {
      runtime.activity(true);
      runtime.setReplies([{ text: "", createdAt: Date.now() + 1, error: "boom" }]);
      runtime.activity(false);
      await settle();
      expect(notifier.sent).toHaveLength(0);
    } finally {
      unwatch();
    }
  });

  it("leave routine runs (their own conversations) to the routine events", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    const routineConversation = CONVERSATION + 1;
    await seedRoutineRun(
      { botId, name: "Digest", prompt: "Summarize", schedule: "{}" },
      routineConversation,
    );
    runtime.activity(true, routineConversation);
    runtime.setReplies([{ text: "", createdAt: Date.now() + 1, error: "boom" }]);
    runtime.activity(false, routineConversation);
    await settle();
    expect(notifier.sent).toHaveLength(0);

    runtime.activity(true);
    runtime.setReplies([{ text: "", createdAt: Date.now() + 1, error: "boom" }]);
    runtime.activity(false);
    await until(() => notifier.sent.length === 1, "run failure push");
    expect(notifier.sent[0].event).toBe("run.failed");
  });

  it("push a long reply's end with a preview, and skip short ones", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ longRunMinutes: 5 });
    wiring = startNotifications(runtime, notifier);
    const start = Date.now();
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(start);
      runtime.activity(true);
      now.mockReturnValue(start + 60_000);
      runtime.setReplies([{ text: "Short answer.", createdAt: start + 60_000 }]);
      runtime.activity(false);
      await settle();
      expect(notifier.sent).toHaveLength(0);

      now.mockReturnValue(start + 2 * 60_000);
      runtime.activity(true);
      now.mockReturnValue(start + 9 * 60_000);
      runtime.setReplies([
        { text: "Here is the full migration plan.", createdAt: start + 9 * 60_000 },
      ]);
      runtime.activity(false);
      await until(() => notifier.sent.length === 1, "long-run push");
      expect(notifier.sent[0]).toMatchObject({
        event: "run.long_done",
        title: "✅ Ops bot finished",
        message: "Here is the full migration plan.",
        priority: -1,
      });
    } finally {
      now.mockRestore();
    }
  });
});

describe("messages a bot sends (#396)", () => {
  it("push what a turn sent while nobody watches, and nothing else", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ longRunMinutes: 5 });
    wiring = startNotifications(runtime, notifier);
    const start = Date.now();
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(start);
      runtime.activity(true);
      now.mockReturnValue(start + 9 * 60_000);
      runtime.setReplies([
        {
          text: "Checked the PR; CI is green, merging is up to the owner.",
          sent: ["Your PR is green and ready to merge."],
          quiet: true,
          createdAt: start + 9 * 60_000,
        },
      ]);
      runtime.activity(false);
      await until(() => notifier.sent.length === 1, "bot message push");
      await settle();
      expect(notifier.sent).toHaveLength(1);
      expect(notifier.sent[0]).toMatchObject({
        event: "bot.message",
        title: "💬 Ops bot",
        message: "Your PR is green and ready to merge.",
        path: `/chats/${botId}`,
      });
    } finally {
      now.mockRestore();
    }
  });

  it("leave an owner's own turn to its reply, even when it called message_owner", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier();
    wiring = startNotifications(runtime, notifier);
    runtime.activity(true);
    runtime.setReplies([
      { text: "Here's the plan.", sent: ["Here's the plan."], createdAt: Date.now() + 1 },
    ]);
    runtime.activity(false);
    await settle();
    expect(notifier.sent).toHaveLength(0);
  });

  it("keep a quiet turn that sent nothing silent, even a long one", async () => {
    const runtime = fakeRuntime();
    const notifier = fakeNotifier({ longRunMinutes: 5 });
    wiring = startNotifications(runtime, notifier);
    const start = Date.now();
    const now = vi.spyOn(Date, "now");
    try {
      now.mockReturnValue(start);
      runtime.activity(true);
      now.mockReturnValue(start + 9 * 60_000);
      runtime.setReplies([
        { text: "Noted the hand-off's result.", quiet: true, createdAt: start + 9 * 60_000 },
      ]);
      runtime.activity(false);
      await settle();
      expect(notifier.sent).toHaveLength(0);
    } finally {
      now.mockRestore();
    }
  });
});

describe("vault alerts", () => {
  it("are locked security pushes to the vault", () => {
    const notifier = fakeNotifier();
    notifyVaultAlert(
      "revealed",
      "Vault value revealed",
      "The password of GitHub was revealed.",
      notifier,
    );
    expect(notifier.sent[0]).toMatchObject({
      event: "vault.alert",
      category: "security",
      title: "🛡️ Vault value revealed",
      path: "/vault",
      priority: 1,
    });
  });
});

describe("routine notifications", () => {
  const run = { runId: "run-1", routineName: "Morning digest", bot: { id: "b1", name: "Ops bot" } };

  it("push a delivered run as the bot's message, opening its chat", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      { status: "delivered", text: "Checked GitHub: 3 new issues, 1 PR merged." },
      notifier,
    );
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]).toMatchObject({
      event: "routine.succeeded",
      title: "Morning digest",
      message: "Ops bot: Checked GitHub: 3 new issues, 1 PR merged.",
      path: "/chats/b1",
      urlTitle: "Open chat",
      priority: -1,
      ttlSeconds: 86_400,
      dedupeKey: "routine:run-1:delivered",
    });
  });

  it("push only the first run of a trouble streak, with its reason", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      { status: "failed", reason: "model error", first: true, pausedReason: null },
      notifier,
    );
    notifyRoutineRun(
      run,
      { status: "failed", reason: "model error", first: false, pausedReason: null },
      notifier,
    );
    notifyRoutineRun(
      run,
      { status: "needs_you", reason: "Needs a Gmail vault login", first: true, pausedReason: null },
      notifier,
    );
    expect(notifier.sent.map((n) => [n.title, n.message, n.path, n.priority])).toEqual([
      ["❌ Morning digest failed", "model error", "/tasks?tab=scheduled", 0],
      ["✋ Morning digest needs you", "Needs a Gmail vault login", "/tasks?tab=scheduled", 0],
    ]);
  });

  it("push the pause, not the run, when trouble pauses the routine", () => {
    const notifier = fakeNotifier();
    notifyRoutineRun(
      run,
      {
        status: "needs_you",
        reason: "Needs a Gmail vault login",
        first: false,
        pausedReason: "Paused after 3 runs in a row went wrong. Last: Needs a Gmail vault login",
      },
      notifier,
    );
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]).toMatchObject({
      title: "⏸️ Morning digest paused",
      message: "Paused after 3 runs in a row went wrong. Last: Needs a Gmail vault login",
      path: "/tasks?tab=scheduled",
      urlTitle: "Open schedules",
    });
  });
});
