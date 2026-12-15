import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import type { ChatState } from "@tiny-agents/agent";
import { bots, db } from "../../../../apps/web/src/server/db";
import { conversationRef } from "../../../../apps/web/src/server/api/bots/bots.conversation";
import {
  createTask,
  recordTaskWork,
} from "../../../../apps/web/src/server/api/tasks/tasks.service";
import {
  decideTaskApproval,
  taskApprovalIntent,
  type TasksHost,
} from "../../../../apps/web/src/server/api/tasks/tasks.work";
import { closeAppRuntime, openAppRuntime, resetAppTables, seedBot } from "../../fixtures";

const waiting = (name: string, extra: Record<string, unknown> = {}): ChatState =>
  ({
    messages: [
      {
        id: "e1",
        role: "assistant",
        text: "",
        status: "streaming",
        createdAt: 0,
        toolCalls: [{ id: "c1", name, args: {}, status: "awaiting_approval", taskId: 7, ...extra }],
      },
    ],
    busy: true,
    queued: [],
  }) as ChatState;

function host(chat: ChatState) {
  const decided: unknown[][] = [];
  const fake = {
    runtime: {
      readChat: async () => chat,
      decideApproval: async (...args: unknown[]) => {
        decided.push(args);
      },
    },
    sideCaller: undefined,
    channel: { post: async () => undefined },
  } as unknown as TasksHost;
  return { fake, decided };
}

async function handedTask(toolPermissions: Record<string, string> = {}) {
  const bot = await seedBot({ toolPermissions: JSON.stringify(toolPermissions) });
  const task = await createTask({ title: "Send the invoice", botId: bot.id });
  await recordTaskWork(task.id, { conversationId: "77" });
  return { bot, task };
}

const permissionsOf = async (id: string) =>
  JSON.parse((await db.query.bots.findFirst({ where: eq(bots.id, id) }))!.toolPermissions);

describe("answering a task's approval", () => {
  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
  });
  afterEach(async () => {
    await closeAppRuntime();
  });

  it("says what the waiting call wants to do, and 404s a wait that is gone", async () => {
    const { task } = await handedTask();
    const { fake } = host(
      waiting("browser_run", { args: { intent: "Open the deploy page", code: "x" } }),
    );

    expect(await taskApprovalIntent(fake, task.id, 7)).toEqual({ intent: "Open the deploy page" });
    await expect(taskApprovalIntent(fake, task.id, 8)).rejects.toThrow("No such approval");
  });

  it("allows the tool from then on when the owner says 'always allow'", async () => {
    const { bot, task } = await handedTask({ send_email: "ask" });
    const { fake, decided } = host(waiting("send_email"));

    await decideTaskApproval(fake, task.id, 7, { decision: "approved", alwaysAllow: "send_email" });

    expect(await permissionsOf(bot.id)).toEqual({ send_email: "allow" });
    expect(decided).toEqual([[conversationRef("77"), 7, "approved"]]);
  });

  it("refuses 'always allow' for a vault use and decides nothing", async () => {
    const { bot, task } = await handedTask({ send_email: "ask" });
    const { fake, decided } = host(waiting("send_email", { vault: { item: "Bank" } }));

    await expect(
      decideTaskApproval(fake, task.id, 7, { decision: "approved", alwaysAllow: "send_email" }),
    ).rejects.toThrow("Vault uses can't be always allowed");

    expect(await permissionsOf(bot.id)).toEqual({ send_email: "ask" });
    expect(decided).toEqual([]);
  });

  it("passes a vault grant through to the runtime", async () => {
    const { task } = await handedTask();
    const { fake, decided } = host(waiting("send_email"));

    await decideTaskApproval(fake, task.id, 7, { decision: "approved", grant: true });

    expect(decided).toEqual([[conversationRef("77"), 7, "approved", { grant: true }]]);
  });
});
