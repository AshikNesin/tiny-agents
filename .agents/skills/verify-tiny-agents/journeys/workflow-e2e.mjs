// Feature: workflow-e2e (features/workflow-e2e.md). One owner sets up an agent end to end through
// the UI: a bot, a skill attached to it, a local vault API key, a connection to a real local MCP
// server (started here, the app's own MCP SDK) whose header value comes from that vault item, the
// connection linked to the bot, and a routine for the bot that fires on its own schedule (the
// one-minute routines-tick job picks it up). Then: the bot's reply lands in its chat as the bot's
// message, which marks the bot unread but raises no waiting signal (tab title, favicon); the
// waiting signal still works for a question, and after a reload every piece is still wired.
// Everything is removed afterwards.
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { journey, expect, DEMO, openSettingsItem } from "../scripts/lib.mjs";

// The MCP SDK is a dependency of packages/agent, not of the repo root.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const sdk = createRequire(path.join(repo, "packages/agent/package.json"));
const load = (spec) => import(pathToFileURL(sdk.resolve(spec)).href);
const { Server } = await load("@modelcontextprotocol/sdk/server/index.js");
const { StreamableHTTPServerTransport } = await load(
  "@modelcontextprotocol/sdk/server/streamableHttp.js",
);
const { ListToolsRequestSchema, CallToolRequestSchema } = await load(
  "@modelcontextprotocol/sdk/types.js",
);

const TOOLS = [
  {
    name: "echo",
    description: "Echo a value back",
    inputSchema: {
      type: "object",
      properties: { value: { type: "string" } },
      required: ["value"],
    },
    annotations: { readOnlyHint: true },
  },
  { name: "reset", description: "Reset the counter", inputSchema: { type: "object" } },
];

/** Stateless Streamable HTTP MCP server on a free loopback port; only `key` gets in. */
async function startMcp(key) {
  const seen = { keys: [] };
  const server = createServer(async (req, res) => {
    if (new URL(req.url ?? "/", "http://x").pathname !== "/mcp") return res.writeHead(404).end();
    if (req.method !== "POST") return res.writeHead(405).end();
    const got = String(req.headers["x-api-key"] ?? "");
    seen.keys.push(got);
    if (got !== key) {
      res.writeHead(401, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32001, message: "Unauthorized" },
          id: null,
        }),
      );
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
    const mcp = new Server(
      { name: "verify-wf-mcp", version: "1.0.0" },
      { capabilities: { tools: {} } },
    );
    mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
    mcp.setRequestHandler(CallToolRequestSchema, async ({ params }) => ({
      content: [{ type: "text", text: `${params.name}:${params.arguments?.value ?? ""}` }],
    }));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => void transport.close().catch(() => {}));
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    seen,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

// The routine's own time zone, typed into the editor.
const ROUTINE_ZONE = "Asia/Kolkata";
const IST_MS = 330 * 60_000; // IST is UTC+05:30 all year (no DST)
/** `YYYY-MM-DDTHH:mm` IST wall clock, the routine editor's datetime-local value. */
const istInput = (ms) => new Date(ms + IST_MS).toISOString().slice(0, 16);

await journey("workflow-e2e", async ({ page, step, proof, cleanup, api, stamp }) => {
  const botName = `WF Bot ${stamp}`;
  const skillName = `wf-skill-${stamp}`;
  const keyTitle = `WF key ${stamp}`;
  const handle = `wf-key-${stamp}`;
  const vaultSecret = `wf-vault-${stamp}-K3y`;
  const typedSecret = `typed-not-vault-${stamp}`;
  const connName = `WF MCP ${stamp}`;
  const routineName = `wf-routine-${stamp}`;
  const prompt = `workflow check ${stamp}`;
  let mcp;
  let botId;
  let skillId;
  let connId;
  let slug;
  let routineId;
  let fireAt;
  const composer = page.getByPlaceholder(new RegExp(`message ${botName}`, "i"));
  const botLink = () => page.getByRole("link", { name: new RegExp(`^${botName}`) });
  const favicon = () =>
    page.evaluate(() => document.querySelector('link[rel="icon"]')?.getAttribute("href"));
  const conn = () => api.get(`/connections/${connId}`);
  const capability = async () =>
    (await api.get("/capabilities")).capabilities.find((c) => c.id === `mcp:${slug}`);
  const toolNames = (cap) => (cap?.tools ?? []).map((t) => t.name ?? t);
  // Skills, Vault and Connections sit in the Settings sidebar, behind the gear.
  const nav = (item) => openSettingsItem(page, item);
  const messages = () => page.getByRole("region", { name: "Messages" });
  const routineTitle = () =>
    messages()
      .getByRole("paragraph")
      .filter({ hasText: new RegExp(`^${routineName}$`) });
  /** Purge the vault item: deleting needs a fresh step-up. */
  const purgeVault = async () => {
    const up = await page.request.post("/api/v1/vault/step-up", {
      data: { password: DEMO.password },
    });
    if (!up.ok()) throw new Error(`vault step-up for cleanup -> ${up.status()}`);
    const res = await page.request.delete(`/api/v1/vault/items/${handle}?purge=true`, {
      headers: { "X-Vault-Step-Up": (await up.json()).data.token },
    });
    if (!res.ok() && res.status() !== 404) throw new Error(`vault purge -> ${res.status()}`);
  };
  /** Changing where a connection points or what it sends, or deleting it, needs a fresh step-up (S4). */
  const freshStepUp = async () => {
    const up = await page.request.post("/api/v1/vault/step-up", {
      data: { password: DEMO.password },
    });
    if (!up.ok()) throw new Error(`vault step-up -> ${up.status()}`);
    return (await up.json()).data.token;
  };
  const withStepUp = async (method, url, data) => {
    const res = await page.request.fetch(`/api/v1${url}`, {
      method,
      data,
      headers: { "X-Vault-Step-Up": await freshStepUp() },
    });
    return res;
  };

  // The delivered run pushes to the owner's phone when Pushover is configured.
  await step("guard: Pushover is not configured on this instance", async () => {
    expect((await api.get("/notifications/status")).state).toBe("not_configured");
  });
  await step("test fixture: a local MCP server that accepts only the vault key", async () => {
    mcp = await startMcp(vaultSecret);
    cleanup(() => mcp.close());
  });

  await step("1. create the bot from New bot", async () => {
    await page
      .getByRole("button", { name: /new bot|create your first bot/i })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await dialog.getByLabel("Name").fill(botName);
    await dialog.getByRole("button", { name: /create bot/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    const made = (await api.get("/bots")).find((b) => b.name === botName);
    botId = made?.id;
    expect(botId, "bot row in GET /bots").toBeTruthy();
    expect(made.modelId, "a bot from the one-form dialog takes the default model").toBe(
      (await api.get("/models")).defaultModelId,
    );
    cleanup(async () => {
      const res = await page.request.delete(`/api/v1/bots/${botId}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete bot ${res.status()}`);
    });
    await expect(botLink()).toBeVisible();
  });

  await step("2. create a skill: it reaches the bot through Every bot", async () => {
    await nav("Skills");
    // The empty page repeats the header's button.
    await page.getByRole("button", { name: "New skill" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New skill" });
    await dialog.getByLabel("Name").fill(skillName);
    await dialog.getByLabel("Description").fill(`Workflow skill ${stamp}`);
    await dialog.getByLabel("Instructions").fill(`# Check ${stamp}\n\nReport briefly.`);
    await dialog.getByRole("button", { name: "Create skill" }).click();
    await expect(page.getByText("Skill created")).toBeVisible();
    skillId = (await api.get("/skills")).find((s) => s.name === skillName)?.id;
    expect(skillId, "skill row in GET /skills").toBeTruthy();
    cleanup(async () => {
      const res = await page.request.delete(`/api/v1/skills/${skillId}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete skill ${res.status()}`);
    });
    await expect(page.getByRole("switch", { name: "Every bot" })).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: `Use ${skillName} with ${botName}` }),
    ).toBeChecked();
    await expect.poll(async () => (await api.get(`/bots/${botId}`)).skillIds).toContain(skillId);
  });
  await proof("skill-attached");

  await step("3. a local vault API key, saved without a step-up", async () => {
    await nav("Vault");
    await expect(page).toHaveURL(/\/vault$/);
    await page.getByRole("button", { name: "New item" }).first().click();
    await page.getByRole("menuitem", { name: "API key", exact: true }).click();
    await page.getByLabel("Name", { exact: true }).fill(keyTitle);
    await page.getByLabel("Key", { exact: true }).fill(vaultSecret);
    await page.getByLabel("Website or API host").fill("127.0.0.1");
    await page.getByText("More options", { exact: true }).click();
    await expect(page.getByLabel("Handle")).toHaveValue(handle);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    cleanup(purgeVault);
    await expect(page.getByRole("dialog", { name: "Confirm it's you" })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/vault/items/${handle}$`));
    await expect(page.getByRole("heading", { name: keyTitle })).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ hasText: /^created · vault_ui/ }),
    ).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: /^used · / })).toHaveCount(0);
    expect(await page.content()).not.toContain(vaultSecret);
  });
  await proof("vault-item");

  await step(
    "4. add the connection (header auth) after the step-up; a typed key is refused by the server",
    async () => {
      await nav("Connections");
      // The empty page repeats the header's button.
      await page.getByRole("button", { name: "Add connection" }).first().click();
      const dialog = page.getByRole("dialog", { name: "Add connection" });
      await dialog.getByLabel("Name").fill(connName);
      await dialog.getByLabel("URL").fill(mcp.url);
      await dialog.getByRole("combobox", { name: "Authentication type" }).click();
      await page.getByRole("option", { name: "API key or header" }).click();
      await expect(dialog.getByLabel("Header name")).toHaveValue("x-api-key");
      await dialog.getByLabel("Secret").fill(typedSecret);
      await dialog.getByRole("button", { name: "Test connection" }).click();
      await expect(dialog.getByRole("alert")).toContainText("Test failed", { timeout: 20_000 });
      await dialog.getByRole("button", { name: "Save" }).click();
      const stepUp = page.getByRole("dialog", { name: "Confirm it's you" });
      await stepUp.getByLabel("Password").fill(DEMO.password);
      await stepUp.getByRole("button", { name: "Confirm" }).click();
      await expect(page.getByText("Connection added")).toBeVisible();
      await expect(page).toHaveURL(/\/connections\/[^/]+$/);
      connId = page.url().split("/").pop();
      cleanup(async () => {
        const res = await withStepUp("DELETE", `/connections/${connId}`);
        if (!res.ok() && res.status() !== 404) throw new Error(`delete connection ${res.status()}`);
      });
      await expect.poll(async () => (await conn()).status, { timeout: 30_000 }).toBe("error");
      expect(mcp.seen.keys).toContain(typedSecret);
      expect(mcp.seen.keys).not.toContain(vaultSecret);
    },
  );
  await proof("connection-refused");

  // No UI sets secretRef yet (features/connections.md): the documented API, then the UI's Reconnect.
  await step(
    "api-only: point the header at the vault item (secretRef); Reconnect connects",
    async () => {
      const res = await withStepUp("PATCH", `/connections/${connId}`, { secretRef: handle });
      expect(res.ok()).toBe(true);
      expect((await res.json()).data.secretRef).toBe(handle);
      await page.reload();
      await page.getByRole("button", { name: "Reconnect" }).click();
      await expect(page.getByText(/^Connected · \d+ tools?$/)).toBeVisible({ timeout: 30_000 });
      await expect.poll(async () => (await conn()).status, { timeout: 30_000 }).toBe("connected");
      expect(mcp.seen.keys).toContain(vaultSecret);
      const row = await conn();
      slug = row.slug;
      expect(row).toMatchObject({ authType: "header", hasSecret: true, secretRef: handle });
      expect(JSON.stringify(row)).not.toContain(vaultSecret);
      await expect(page.getByText("Connected", { exact: true }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: /^echo\b/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /^reset\b/ })).toBeVisible();
      expect(await page.content()).not.toContain(vaultSecret);
    },
  );

  await step("5. the connection reaches the bot through Every bot (Used by bots)", async () => {
    await expect(page.getByRole("switch", { name: "Every bot" })).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: `Use ${connName} tools in ${botName}` }),
    ).toBeChecked();
    await expect.poll(async () => (await conn()).botIds).toContain(botId);
    expect((await api.get(`/bots/${botId}`)).connectionIds).toContain(connId);
    await expect
      .poll(async () =>
        toolNames(await capability())
          .sort()
          .join(","),
      )
      .toBe(`mcp__${slug}__echo,mcp__${slug}__reset`);
  });
  await proof("connection-linked");

  await step("the vault item's Activity shows the connection used it", async () => {
    await page.goto(`/vault/items/${handle}`);
    const used = page.getByRole("listitem").filter({ hasText: /^used · mcp/ });
    await expect(used.first()).toContainText(`mcp:${slug}`);
    expect(await page.content()).not.toContain(vaultSecret);
  });
  await proof("vault-used");

  await step("6. schedule a once routine for the bot, 1-2 minutes ahead (editor)", async () => {
    await page.goto("/tasks?tab=scheduled");
    await expect(page.getByRole("tab", { name: /^Scheduled/, selected: true })).toBeVisible();
    await page
      .getByRole("button", { name: /new schedule/i })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "New schedule" });
    await dialog.getByRole("combobox", { name: "Bot" }).click();
    await page.getByRole("option", { name: botName }).click();
    await dialog.getByLabel("Prompt").fill(prompt);
    await dialog.getByLabel(/^Name/).fill(routineName);
    await dialog.getByLabel("Time zone").fill(ROUTINE_ZONE);
    await dialog.getByRole("tab", { name: "Once" }).click();
    fireAt = Math.floor((Date.now() + 120_000) / 60_000) * 60_000;
    await dialog.getByLabel("Run at").fill(istInput(fireAt));
    await expect(
      dialog.getByText(new RegExp(`^Once, .*${istInput(fireAt).slice(11)} IST$`)),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText("Schedule created")).toBeVisible();
    routineId = (await api.get("/routines")).find((r) => r.name === routineName)?.id;
    expect(routineId, "routine row in GET /routines").toBeTruthy();
    cleanup(async () => {
      const res = await page.request.delete(`/api/v1/routines/${routineId}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete routine ${res.status()}`);
    });
    const row = await api.get(`/routines/${routineId}`);
    expect(row).toMatchObject({
      botId,
      enabled: true,
      action: "ask",
      tz: ROUTINE_ZONE,
      timeZone: ROUTINE_ZONE,
    });
    expect(new Date(row.nextRunAt).getTime()).toBe(fireAt);
    expect((await api.get(`/routines/${routineId}/runs`)).runs).toEqual([]);
  });
  await proof("routine-armed");

  await step("elsewhere in the app before the slot: no attention signal", async () => {
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("link", { name: "Home", exact: true })
      .click();
    await expect(page).toHaveTitle("Home · tiny-agents");
    await expect(botLink()).toHaveAccessibleName(botName);
    expect(await favicon()).toBe("/favicon.svg");
  });

  // Up to 120 s until the slot, the next minute's tick, the faux reply at 6 tokens/s, margin.
  await step("7. the routine fires by itself; its run is delivered (API)", async () => {
    await expect
      .poll(
        async () =>
          (await api.get(`/routines/${routineId}/runs`)).runs.map(
            (r) => `${r.trigger}:${r.status}`,
          ),
        { timeout: Math.max(0, fireAt - Date.now()) + 150_000, intervals: [2_000] },
      )
      .toEqual(["schedule:delivered"]);
    const [run] = (await api.get(`/routines/${routineId}/runs`)).runs;
    expect(new Date(run.scheduledFor).getTime()).toBe(fireAt);
    expect(run.output).toMatch(/^Echo: /);
    expect(run.output).toContain(prompt);
  });

  // features/notifications.md: the count, title and favicon badge mean a bot waits on an
  // approval or a question. A delivered routine message waits on nobody: it marks the bot unread
  // (a new message in its chat), and the waiting signals stay quiet.
  await step(
    "a delivered routine message makes the bot unread (API), with no waiting signal",
    async () => {
      await expect
        .poll(async () => (await api.get("/bots")).find((b) => b.id === botId)?.unread)
        .toBe(true);
      const bot = (await api.get("/bots")).find((b) => b.id === botId);
      expect(bot).toMatchObject({ approvals: 0, questions: 0, replying: false });
      expect(bot.lastMessagePreview).toContain(routineName);
      await expect(page).toHaveTitle("Home · tiny-agents");
      expect(await favicon()).toBe("/favicon.svg");
    },
  );
  // The page is still open on Home: the sidebar should learn of the new message by itself,
  // as it does when a bot replies in a chat the owner is not looking at.
  await step("the open page's sidebar marks the bot unread without a reload", async () => {
    await expect(botLink()).toHaveAccessibleName(`${botName}, unread`, { timeout: 20_000 });
    await expect(page.getByLabel("Unread", { exact: true })).toBeVisible();
  });
  await step(
    "after a reload the sidebar marks the bot unread; title and favicon stay quiet",
    async () => {
      await page.reload();
      await expect(botLink()).toHaveAccessibleName(`${botName}, unread`);
      await expect(page.getByLabel("Unread", { exact: true })).toBeVisible();
      await expect(page).toHaveTitle("Home · tiny-agents");
      expect(await favicon()).toBe("/favicon.svg");
    },
  );
  await proof("unread-after-run");

  await step("8. the reply lands in the bot's chat as the bot's message", async () => {
    await botLink().click();
    await expect(page).toHaveTitle(`${botName} · tiny-agents`);
    await expect(routineTitle()).toBeVisible({ timeout: 30_000 });
    const reply = messages().getByText(/^Echo: \[Routine "/);
    await expect(reply).toContainText(prompt);
    await expect(reply).toContainText(`(${ROUTINE_ZONE})`);
    // Rendered markdown, and a delivered run has no run card.
    await expect(messages().getByText(`**${routineName}**`)).toHaveCount(0);
    await expect(page.getByTestId("routine-runs")).toHaveCount(0);
    // Opening the chat reads it.
    await expect
      .poll(async () => (await api.get("/bots")).find((b) => b.id === botId)?.unread)
      .toBe(false);
    await expect(botLink()).toHaveAccessibleName(botName);
  });
  await proof("chat-line");

  await step(
    "the signal itself works for this bot: /ask raises (1), answering clears it",
    async () => {
      await composer.click();
      await composer.fill("/ask set up the project");
      await composer.press("Enter");
      const card = page.getByTestId("question-card");
      await expect(card).toBeVisible({ timeout: 45_000 });
      await expect(page).toHaveTitle(`(1) ${botName} · tiny-agents`);
      await expect(page.getByLabel("1 question for you", { exact: true })).toBeVisible();
      expect(await favicon()).not.toBe("/favicon.svg");
      await proof("attention-question");
      await card.getByRole("radio", { name: /React/ }).click();
      await card.getByRole("checkbox", { name: /Auth/ }).click();
      await card.getByRole("button", { name: /Next/ }).click();
      await card.getByRole("textbox", { name: "Anything else I should know?" }).fill(stamp);
      await card.getByRole("button", { name: /Send answers/ }).click();
      await expect(card).not.toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveTitle(`${botName} · tiny-agents`, { timeout: 15_000 });
      expect(await favicon()).toBe("/favicon.svg");
    },
  );

  await step("9. after a reload everything is still wired (API)", async () => {
    await page.reload();
    await expect(routineTitle()).toBeVisible({ timeout: 30_000 });
    const bot = await api.get(`/bots/${botId}`);
    expect(bot.skillIds).toContain(skillId);
    expect(bot.connectionIds).toContain(connId);
    expect((await api.get(`/skills/${skillId}`)).botIds).toContain(botId);
    const row = await conn();
    expect(row).toMatchObject({ status: "connected", secretRef: handle });
    expect(row.botIds).toContain(botId);
    expect(row.tools.map((t) => t.name).sort()).toEqual(
      [`mcp__${slug}__echo`, `mcp__${slug}__reset`].sort(),
    );
    expect(toolNames(await capability()).sort()).toEqual([
      `mcp__${slug}__echo`,
      `mcp__${slug}__reset`,
    ]);
    expect(await api.get(`/routines/${routineId}`)).toMatchObject({ botId, done: true });
  });

  await step("the bot's Edit dialog shows the skill and the connection on", async () => {
    await page.getByRole("button", { name: `${botName} actions` }).click();
    await page.getByRole("menuitem", { name: "Edit bot" }).click();
    const dialog = page.getByRole("dialog", { name: `Edit ${botName}` });
    await expect(dialog.getByRole("switch", { name: `Assign ${skillName}` })).toBeChecked();
    const sw = dialog.getByRole("switch", { name: `Enable ${connName}` });
    await sw.scrollIntoViewIfNeeded();
    await expect(sw).toBeChecked();
    await proof("bot-wired");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).not.toBeVisible();
  });

  await step("Connections and the Scheduled tab agree after the reload", async () => {
    await nav("Connections");
    // The list row carries the tool count and the status; who uses it is on the connection's page.
    const row = page.getByRole("link", { name: new RegExp(`^${connName}`) });
    await expect(row).toContainText("2 tools");
    await expect(row).toContainText("Connected");
    await row.click();
    await expect(
      page.getByRole("checkbox", { name: `Use ${connName} tools in ${botName}` }),
    ).toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: new RegExp(`^Use ${connName} tools in `), checked: true }),
    ).toHaveCount(1);
    await page.goto("/tasks?tab=scheduled");
    const run = page.getByRole("listitem").filter({ hasText: routineName }).filter({
      hasText: "sent you a message",
    });
    await expect(run).toContainText("schedule");
  });
  await proof("pages-after-reload");
});
