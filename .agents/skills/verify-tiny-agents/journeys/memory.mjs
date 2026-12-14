// Feature: memory (features/memory.md). The /memory page of Markdown pages: a bot's
// MEMORY.md written and saved, a topic page, revision history and undo, search, the
// per-bot "learns from chats" switch, and deleting a topic page.
import { journey, expect, openAccountMenuItem } from "../scripts/lib.mjs";

await journey("memory", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Memory Bot ${stamp}`;
  const fact = `- Prefers green tea ${stamp}`;
  const edited = `- Prefers oolong tea ${stamp}`;
  const topicNote = `- Brews at 80C ${stamp}`;
  const topicPath = `topics/tea-${stamp}.md`;
  const section = page.getByRole("region", { name: `${name} memory` });
  const core = section.getByRole("textbox", { name: "MEMORY.md" });
  let botId;

  const pagesOf = async () => (await api.get("/memory/pages")).botPages[botId] ?? [];
  const pageAt = async (path) => (await pagesOf()).find((p) => p.path === path);

  await step("setup: create a faux bot through the API", async () => {
    const bot = await api.post("/bots", { name, modelId: "test-model" });
    botId = bot.id;
    cleanup(async () => {
      await api.delete(`/bots/${botId}`);
      expect((await api.get("/bots")).some((b) => b.id === botId)).toBe(false);
    });
  });

  await step("open Memory from the account menu", async () => {
    await page.goto(`/chats/${botId}`);
    await expect(page.getByRole("textbox", { name: `Message ${name}` })).toBeVisible({
      timeout: 15_000,
    });
    await openAccountMenuItem(page, "Memory");
    await expect(page).toHaveURL(/\/memory$/);
    await expect(page.getByRole("heading", { name: "Memory", level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: "Shared memory" })).toBeVisible();
  });

  await step("a new bot has an empty MEMORY.md, no topics, learning on", async () => {
    await expect(section.getByText("Core only")).toBeVisible({ timeout: 15_000 });
    await expect(core).toHaveValue("");
    await expect(
      section.getByRole("switch", { name: `Turn off memory for ${name}` }),
    ).toHaveAttribute("aria-checked", "true");
    expect(await pageAt("MEMORY.md")).toBeUndefined();
  });

  await step("write MEMORY.md and Save: saved as yours", async () => {
    await core.fill(fact);
    await section.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved MEMORY.md")).toBeVisible();
    await expect.poll(async () => (await pageAt("MEMORY.md"))?.content).toBe(fact);
    expect(await pageAt("MEMORY.md")).toMatchObject({ lastSource: "user", revision: 1 });
    await expect(section.getByText(/^You · /).first()).toBeVisible();
  });
  await proof("added");

  await step("a topic page for the bot: New topic, Create", async () => {
    await section.getByRole("button", { name: "New topic" }).click();
    const dialog = page.getByRole("dialog", { name: "New topic page" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
    await dialog.getByLabel("Topic name").fill(`Tea ${stamp}`);
    await expect(dialog.getByText(topicPath)).toBeVisible();
    await dialog.getByLabel("Notes (Markdown)").fill(topicNote);
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText(`Created ${topicPath}`)).toBeVisible();
    await expect(section.getByText("1 topic", { exact: true })).toBeVisible();
    await section
      .getByRole("button", { name: new RegExp(`^${topicPath.replace(/\./g, "\\.")} You`) })
      .click();
    await expect(section.getByRole("textbox", { name: topicPath })).toHaveValue(topicNote);
    expect((await pageAt(topicPath))?.content).toBe(topicNote);
  });

  await step("second view: reload keeps MEMORY.md and the topic", async () => {
    await page.reload();
    await expect(core).toHaveValue(fact, { timeout: 15_000 });
    await expect(section.getByText(topicPath)).toBeVisible();
  });

  await step(
    "edit MEMORY.md, then History → Undo latest change brings the old text back",
    async () => {
      await core.fill(edited);
      await section.getByRole("button", { name: "Save", exact: true }).click();
      await expect.poll(async () => (await pageAt("MEMORY.md"))?.content).toBe(edited);
      await section.getByRole("button", { name: "History for MEMORY.md" }).click();
      const history = page.getByRole("dialog", { name: "MEMORY.md history" });
      await expect(history).toBeVisible();
      await expect(history.getByText(/^v2 · You$/)).toBeVisible();
      await expect(history.getByText(/^v1 · You$/)).toBeVisible();
      await history.getByRole("button", { name: "Undo latest change" }).click();
      await expect(page.getByText("Reverted MEMORY.md")).toBeVisible();
      await expect(core).toHaveValue(fact);
      await expect.poll(async () => (await pageAt("MEMORY.md"))?.content).toBe(fact);
    },
  );
  await proof("restored");

  await step("search across bots: a hit keeps the section, a miss says so", async () => {
    const search = page.getByRole("searchbox", { name: "Search memories" });
    await search.fill(`green tea ${stamp}`);
    await expect(core).toHaveValue(fact);
    await search.fill(`nothing-${stamp}`);
    await expect(page.getByText("No matching memory pages")).toBeVisible();
    await expect(section).toHaveCount(0);
    await search.fill("");
    await expect(core).toHaveValue(fact);
  });
  await proof("searched");

  await step("turn memory off for the bot: note shown, persisted", async () => {
    await section.getByRole("switch", { name: `Turn off memory for ${name}` }).click();
    await expect(
      section.getByRole("switch", { name: `Turn on memory for ${name}` }),
    ).toHaveAttribute("aria-checked", "false");
    await expect(section.getByText(/Off\. This bot no longer learns from chats/)).toBeVisible();
    await expect(section.getByRole("button", { name: "Dream" })).toBeDisabled();
    await expect.poll(async () => (await api.get(`/bots/${botId}`)).memoryEnabled).toBe(false);
    await page.reload();
    await expect(
      section.getByRole("switch", { name: `Turn on memory for ${name}` }),
    ).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  });
  await proof("off");
  await step("turn it back on", async () => {
    await section.getByRole("switch", { name: `Turn on memory for ${name}` }).click();
    await expect.poll(async () => (await api.get(`/bots/${botId}`)).memoryEnabled).toBe(true);
  });

  await step(
    "delete the topic page after confirming: gone from the page and the list",
    async () => {
      await section.getByRole("button", { name: `Delete ${topicPath}` }).click();
      const confirm = page.getByRole("alertdialog", { name: `Delete ${topicPath}?` });
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByText(`Deleted ${topicPath}`)).toBeVisible();
      await expect(section.getByText(topicPath)).toHaveCount(0);
      await expect(section.getByText("Core only")).toBeVisible();
      expect(await pageAt(topicPath)).toBeUndefined();
      expect((await pageAt("MEMORY.md"))?.content).toBe(fact);
    },
  );
  await proof("deleted");
});
