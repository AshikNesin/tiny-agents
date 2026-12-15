// Feature: assistants (features/assistants.md). An outside MCP client connects with an
// API key, the owner gives it a bot in Settings → Use from other apps, and a tool set to ask waits for
// the owner's Approve on that page.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { journey, expect } from "../scripts/lib.mjs";

await journey("assistants", async ({ page, step, proof, cleanup, api, stamp }) => {
  const botName = `Hands ${stamp}`;
  const keyName = `Outside ${stamp}`;
  const row = () => page.getByRole("listitem").filter({ hasText: `${keyName} (API key)` });
  const names = async (client) => (await client.listTools()).tools.map((tool) => tool.name);
  let client;
  let botId;

  await step("setup: a bot whose artifact_write asks, and an API key", async () => {
    const { defaultModelId } = await api.get("/models");
    botId = (
      await api.post("/bots", {
        name: botName,
        modelId: defaultModelId,
        toolPermissions: { artifact_write: "ask" },
      })
    ).id;
    cleanup(() => api.delete(`/bots/${botId}`));
    const created = await api.post("/mcp/keys", { name: keyName });
    cleanup(() => api.delete(`/mcp/keys/${created.apiKey.id}`));
    client = new Client({ name: "verify-client", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", process.env.TA_VERIFY_URL), {
        requestInit: { headers: { authorization: `Bearer ${created.secret}` } },
      }),
    );
    cleanup(() => client.close());
  });

  await step("a new connection sees whoami only", async () => {
    expect(await names(client)).toEqual(["whoami"]);
  });

  await step("Settings → Use from other apps lists it with no bot", async () => {
    await page.goto("/settings/mcp");
    await expect(row()).toBeVisible();
    await expect(row().getByText("No bot: it can only see who you are")).toBeVisible();
  });
  await proof("no-bot");

  await step("the owner picks its bot, and the client now sees that bot's tools", async () => {
    await row()
      .getByRole("combobox", { name: `Bot for ${keyName} (API key)` })
      .click();
    await page.getByRole("option", { name: botName }).click();
    await expect(row().getByText("No tool calls yet")).toBeVisible();
    const tools = await names(client);
    expect(tools).toContain("artifact_write");
    expect(tools).toContain("artifact_read");
    expect(tools).not.toContain("list_tasks");
    expect(tools).not.toContain("ask_owner");
  });

  let pending;
  await step("a tool set to ask waits, and the page shows it", async () => {
    pending = client.callTool({
      name: "artifact_write",
      arguments: { title: `Plan ${stamp}`, name: "plan.md", content: "# Plan" },
    });
    await expect(row().getByText("Needs approval")).toBeVisible({ timeout: 15_000 });
    await expect(row().getByText("artifact_write")).toBeVisible();
  });
  await proof("needs-approval");

  await step("Approve runs it and the client gets the result", async () => {
    await row().getByRole("button", { name: "Approve" }).click();
    const result = await pending;
    expect(result.isError ?? false).toBe(false);
    expect(JSON.stringify(result.content)).toContain("Plan");
    await expect(row().getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(row().getByText(/Last used artifact_write/)).toBeVisible({ timeout: 15_000 });
  });
  await proof("approved");

  await step("No bot takes the tools away again", async () => {
    await row()
      .getByRole("combobox", { name: `Bot for ${keyName} (API key)` })
      .click();
    await page.getByRole("option", { name: "No bot" }).click();
    await expect.poll(() => names(client)).toEqual(["whoami"]);
  });
});
