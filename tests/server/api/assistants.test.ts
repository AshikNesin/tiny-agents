import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { McpCaller } from "../../../packages/core/src/mcp/mcp.routes";
import type { AgentRuntime } from "../../../packages/agent/src/runtime";
import { assistantsPlugin } from "../../../apps/web/src/core-plugins/assistants/plugin";
import { assistantTools } from "../../../apps/web/src/core-plugins/assistants/server/assistants.service";
import { ownerTurnOf } from "../../../apps/web/src/server/api/bots/bots.owner";
import { startPlugins, type StartedPlugins } from "../../../apps/web/src/server/plugins";
import { assistants, bots, db } from "../../../apps/web/src/server/db";
import type { Assistant } from "../../../apps/web/src/core-plugins/assistants/contract";
import { api, createTestApp, signIn } from "../helpers";
import { closeAppRuntime, openAppRuntime, resetAppTables, seedBot, until } from "../fixtures";

const app = createTestApp();
let started: StartedPlugins | undefined;

afterEach(async () => {
  await started?.stop();
  started = undefined;
  await closeAppRuntime();
  await resetAppTables();
});

async function connect(secret: string) {
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
      fetch: async (url: string | URL, init?: RequestInit) => app.request(url.toString(), init),
      requestInit: { headers: { authorization: `Bearer ${secret}` } },
    }),
  );
  return client;
}

const names = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name);

async function listed(token: string): Promise<Assistant[]> {
  return (await api<Assistant[]>(app, "/api/v1/assistants", { token })).body.data!;
}

async function setUp(permissions: Record<string, "allow" | "ask" | "off"> = {}) {
  const runtime = await openAppRuntime();
  started = startPlugins({ runtime, sideCaller: undefined }, [assistantsPlugin]);
  const { token, user } = await signIn(app);
  const key = await api<{ apiKey: { id: number }; secret: string }>(app, "/api/v1/mcp/keys", {
    method: "POST",
    token,
    json: { name: "Grok" },
  });
  const client = await connect(key.body.data!.secret);
  const bot = await seedBot({ toolPermissions: JSON.stringify(permissions) });
  const caller = {
    user: { userId: user.id, email: user.email },
    scopes: ["mcp"],
    via: "api_key",
    clientId: `api_key:${key.body.data!.apiKey.id}`,
  } as McpCaller;
  return { runtime, token, client, bot, caller };
}

async function bind(token: string, client: Client, botId: string | null): Promise<Assistant> {
  await client.listTools();
  const [assistant] = await listed(token);
  const bound = await api<Assistant>(app, `/api/v1/assistants/${assistant!.id}/bot`, {
    method: "PUT",
    token,
    json: { botId },
  });
  expect(bound.status).toBe(200);
  return bound.body.data!;
}

function decide(token: string, id: string, taskId: number, decision: "approved" | "denied") {
  return api<Assistant>(app, `/api/v1/assistants/${id}/approvals/${taskId}`, {
    method: "POST",
    token,
    json: { decision },
  });
}

async function waitingApproval(token: string) {
  return until(async () => (await listed(token))[0]!.approvals[0], "the approval to be asked for");
}

describe("an outside assistant over MCP", () => {
  it("gets only whoami until the owner gives its connection a bot", async () => {
    const { token, client } = await setUp();
    expect(await names(client)).toEqual(["whoami"]);
    expect(await listed(token)).toMatchObject([
      { clientId: expect.stringMatching(/^api_key:\d+$/), bot: null, approvals: [], calls: [] },
    ]);
  });

  it("lists its bot's tools, without the owner-only ones, the owner's chat tools, or any turned off", async () => {
    const { token, client, bot } = await setUp({ artifact_edit: "off" });
    const bound = await bind(token, client, bot.id);
    expect(bound.bot).toEqual({ id: bot.id, name: bot.name });

    const tools = await names(client);
    expect(tools).toContain("artifact_read");
    expect(tools).toContain("load_skill");
    expect(tools).not.toContain("artifact_edit");
    expect(tools).not.toContain("list_tasks");
    expect(tools).not.toContain("create_routine");
    expect(tools).not.toContain("ask_owner");
    expect(tools).not.toContain("message_owner");
    expect(tools).not.toContain("find_tools");
  });

  it("marks read-only tools so the assistant's own permission screen can tell them apart", async () => {
    const { token, client, bot } = await setUp();
    await bind(token, client, bot.id);
    const { tools } = await client.listTools();
    const hint = (name: string) =>
      tools.find((tool) => tool.name === name)?.annotations?.readOnlyHint;
    expect(hint("artifact_read")).toBe(true);
    expect(hint("artifact_write")).toBe(false);
  });

  it("runs an allowed tool through the gate and records the call", async () => {
    const { token, client, bot } = await setUp({ artifact_read: "allow" });
    await bind(token, client, bot.id);

    const result = await client.callTool({ name: "artifact_read", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.content).toEqual([{ type: "text", text: expect.any(String) }]);

    const [assistant] = await until(async () => {
      const all = await listed(token);
      return all[0]!.calls.length > 0 ? all : undefined;
    }, "the call to be recorded");
    expect(assistant!.calls).toMatchObject([{ tool: "artifact_read", failed: false }]);
    expect(assistant!.lastCallAt).not.toBeNull();
  });

  it("holds a tool set to ask until the owner approves it in tiny-agents", async () => {
    const { token, client, bot } = await setUp({ artifact_read: "ask" });
    const { id } = await bind(token, client, bot.id);

    const pending = client.callTool({ name: "artifact_read", arguments: {} });
    const approval = await waitingApproval(token);
    expect(approval.tool).toBe("artifact_read");

    expect((await decide(token, id, approval.taskId, "approved")).status).toBe(200);
    expect((await pending).isError).toBeFalsy();
    expect((await listed(token))[0]!.approvals).toEqual([]);
  });

  it("does not run a tool the owner denies", async () => {
    const { token, client, bot } = await setUp({ artifact_write: "ask" });
    const { id } = await bind(token, client, bot.id);

    const pending = client.callTool({
      name: "artifact_write",
      arguments: { title: "Plan", name: "plan.md", content: "# Plan" },
    });
    const approval = await waitingApproval(token);
    await decide(token, id, approval.taskId, "denied");

    expect((await pending).isError).toBe(true);
    const after = await client.callTool({ name: "artifact_read", arguments: {} });
    expect(JSON.stringify(after.content)).not.toContain("Plan");
  });

  it("answers 404 for an approval that is not waiting, and for someone else's connection", async () => {
    const { token, client, bot } = await setUp();
    const { id } = await bind(token, client, bot.id);
    expect((await decide(token, id, 12_345, "approved")).status).toBe(404);

    const other = await signIn(app);
    expect((await listed(other.token)).length).toBe(0);
    const stolen = await api(app, `/api/v1/assistants/${id}/bot`, {
      method: "PUT",
      token: other.token,
      json: { botId: bot.id },
    });
    expect(stolen.status).toBe(404);
  });

  it("goes back to whoami alone when the owner unbinds it or deletes its bot", async () => {
    const { token, client, bot } = await setUp();
    await bind(token, client, bot.id);
    expect(await names(client)).toContain("artifact_read");

    await bind(token, client, null);
    expect(await names(client)).toEqual(["whoami"]);

    await bind(token, client, bot.id);
    await db.delete(bots).where(eq(bots.id, bot.id));
    expect(await names(client)).toEqual(["whoami"]);
  });
});

describe("a call that outlasts the assistant's patience", () => {
  async function tool(caller: McpCaller, runtime: AgentRuntime, name: string) {
    const offers = await assistantTools(caller, runtime, 40);
    return offers.find((offer) => offer.name === name)!;
  }
  const signal = () => new AbortController().signal;

  it("tells the assistant to ask the owner and call again, then hands over the one result", async () => {
    const { runtime, token, client, bot, caller } = await setUp({ artifact_write: "ask" });
    const { id } = await bind(token, client, bot.id);
    const args = { title: "Plan", name: "plan.md", content: "# Plan" };

    const first = await (
      await tool(caller, runtime, "artifact_write")
    ).call(args, {
      signal: signal(),
    });
    expect(first.isError).toBe(true);
    expect(first.pending).toBe("approval");
    expect(first.text).toBe(
      "artifact_write has not run yet: it is waiting for the owner's approval in tiny-agents " +
        "(Settings → Use from other apps). Ask them to approve it there, then call artifact_write again with " +
        "exactly the same arguments to get its result. Do not change the arguments, or it starts over.",
    );

    const again = await (
      await tool(caller, runtime, "artifact_write")
    ).call(args, {
      signal: signal(),
    });
    expect(again.text).toBe(first.text);
    const waiting = (await listed(token))[0]!.approvals;
    expect(waiting.length).toBe(1);

    await decide(token, id, waiting[0]!.taskId, "approved");
    const done = await until(async () => {
      const result = await (
        await tool(caller, runtime, "artifact_write")
      ).call(args, {
        signal: signal(),
      });
      return result.isError ? undefined : result;
    }, "the approved call's result");
    expect(done.text).toContain("Plan");

    const artifacts = await (
      await tool(caller, runtime, "artifact_read")
    ).call({}, { signal: signal() });
    expect(artifacts.text.match(/Plan/g)?.length).toBe(1);
  });
});

describe("the conversation behind an assistant's connection", () => {
  it("belongs to its bot and is never an owner turn", async () => {
    const { runtime, token, client, bot } = await setUp({ artifact_read: "allow" });
    await bind(token, client, bot.id);
    await client.callTool({ name: "artifact_read", arguments: {} });

    const row = await db.query.assistants.findFirst({ where: eq(assistants.botId, bot.id) });
    expect(row!.conversationId).not.toBeNull();
    expect(row!.conversationId).not.toBe(bot.conversationId);
    const turn = await ownerTurnOf(Number(row!.conversationId), () => runtime);
    expect(turn).toMatchObject({
      status: "outside",
      owner: { kind: "outside", bot: { id: bot.id }, caller: row!.clientId },
    });
  });

  it("starts over when the connection moves to another bot", async () => {
    const { token, client, bot } = await setUp({ artifact_read: "allow" });
    await bind(token, client, bot.id);
    await client.callTool({ name: "artifact_read", arguments: {} });
    const before = await db.query.assistants.findFirst({ where: eq(assistants.botId, bot.id) });

    const second = await seedBot({ toolPermissions: JSON.stringify({ artifact_read: "allow" }) });
    await bind(token, client, second.id);
    await client.callTool({ name: "artifact_read", arguments: {} });
    const after = await db.query.assistants.findFirst({ where: eq(assistants.botId, second.id) });
    expect(after!.conversationId).not.toBeNull();
    expect(after!.conversationId).not.toBe(before!.conversationId);
  });
});
