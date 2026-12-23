import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import type { AgentRuntime, ChatState } from "@tiny-agents/agent";
import { bots, db } from "../../../../apps/web/src/server/db";
import { conversationRef } from "../../../../apps/web/src/server/api/bots/bots.conversation";
import {
  createTask,
  recordTaskWork,
} from "../../../../apps/web/src/core-plugins/tasks/server/tasks.service";
import type { TasksHost } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.host";
import {
  decideTaskApproval,
  taskApprovalIntent,
} from "../../../../apps/web/src/core-plugins/tasks/server/tasks.work";
import {
  closeAppRuntime,
  createFakeRuntime,
  installFakeRuntime,
  resetAppTables,
  seedBot,
  type FakeRuntime,
} from "../../fixtures";

const OWNER = { kind: "owner", userId: 1 } as const;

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

function host(chat: ChatState): { fake: TasksHost; runtime: FakeRuntime } {
  const runtime = installFakeRuntime(
    createFakeRuntime({ readChat: vi.fn<AgentRuntime["readChat"]>(async () => chat) }),
  );
  return {
    fake: {
      runtime,
      sideCaller: undefined,
      channel: { post: async () => ({ conversationId: 1 }) },
    },
    runtime,
  };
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
    const { fake, runtime } = host(waiting("send_email"));

    await decideTaskApproval(
      fake,
      task.id,
      7,
      { decision: "approved", alwaysAllow: "send_email" },
      OWNER,
    );

    expect(await permissionsOf(bot.id)).toEqual({ send_email: "allow" });
    expect(runtime.decideApproval.mock.calls).toEqual([[conversationRef("77"), 7, "approved"]]);
  });

  it("lets the task's own running conversation use the tool at once after 'always allow'", async () => {
    const { task } = await handedTask({ send_email: "ask" });
    const { fake, runtime } = host(waiting("send_email"));

    await decideTaskApproval(
      fake,
      task.id,
      7,
      { decision: "approved", alwaysAllow: "send_email" },
      OWNER,
    );

    const taskConfigs = runtime.configure.mock.calls
      .filter(([ref]) => ref === conversationRef("77"))
      .map(([, config]) => config.capabilities?.permissions?.send_email);
    expect(taskConfigs).toEqual(["allow"]);
  });

  it("refuses 'always allow' for a vault use and decides nothing", async () => {
    const { bot, task } = await handedTask({ send_email: "ask" });
    const { fake, runtime } = host(waiting("send_email", { vault: { item: "Bank" } }));

    await expect(
      decideTaskApproval(
        fake,
        task.id,
        7,
        { decision: "approved", alwaysAllow: "send_email" },
        OWNER,
      ),
    ).rejects.toThrow("Vault uses can't be always allowed");

    expect(await permissionsOf(bot.id)).toEqual({ send_email: "ask" });
    expect(runtime.decideApproval).not.toHaveBeenCalled();
  });

  it("passes a vault grant through to the runtime", async () => {
    const { task } = await handedTask();
    const { fake, runtime } = host(waiting("send_email"));

    await decideTaskApproval(fake, task.id, 7, { decision: "approved", grant: true }, OWNER);

    expect(runtime.decideApproval.mock.calls).toEqual([
      [conversationRef("77"), 7, "approved", { grant: true }],
    ]);
  });
});
