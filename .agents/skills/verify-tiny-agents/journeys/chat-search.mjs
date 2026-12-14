// Feature: chat-search (features/chat-search.md). A bot finds a message from an earlier chat with
// search_past_chats, stops finding it once that chat is deleted, and refuses when memory is off.
import { journey, expect } from "../scripts/lib.mjs";

await journey("chat-search", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Recall Bot ${stamp}`;
  const word = `heron${stamp}`;
  const fact = `the staging port is 6543 ${word}`;
  const composer = page.getByPlaceholder(`Message ${name}`);
  const transcript = page.locator("main");
  let botId;

  const say = async (text, reply) => {
    await composer.fill(text);
    await composer.press("Enter");
    await expect(transcript.getByText(reply).last()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("button", { name: "Send message" })).toBeVisible({
      timeout: 30_000,
    });
  };

  await step("setup: a bot of its own via the API", async () => {
    const { defaultModelId } = await api.get("/models");
    botId = (await api.post("/bots", { name, modelId: defaultModelId })).id;
    cleanup(async () => {
      await api.delete(`/bots/${botId}`);
      expect((await api.get("/bots")).some((b) => b.id === botId)).toBe(false);
    });
    await page.goto(`/chats/${botId}`);
    await expect(composer).toBeVisible({ timeout: 15_000 });
  });

  await step("say a fact, then leave that chat", async () => {
    await say(fact, `Echo: ${fact}`);
    await api.post(`/bots/${botId}/reset`);
    await page.reload();
    await expect(transcript.getByText(`Echo: ${fact}`)).toHaveCount(0, { timeout: 15_000 });
  });

  const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const quoted = (title) =>
    transcript.getByRole("paragraph").filter({
      hasText: new RegExp(`^<past_chat title="${escaped(title)}"`),
    });

  await step("in the new chat the bot finds the fact, under the past chat's title", async () => {
    await say(`/recall ${word}`, /Found 1 match in earlier chats/);
    await expect(quoted(fact)).toHaveCount(1);
    await expect(quoted(fact)).toContainText(`owner: ${fact} you: Echo: ${fact}`);
    // The sidebar's preview of this reply lands a moment later; the proof waits for it.
    await expect(
      page.getByRole("complementary", { name: "Sidebar" }).getByRole("link", { name }),
    ).toContainText("Echo: Found 1 match", { timeout: 15_000 });
  });
  await proof("found");

  await step("after the past chat is deleted, only this chat's own messages match", async () => {
    const { chats } = await api.get(`/bots/${botId}/chats`);
    expect(chats.map((chat) => chat.title)).toEqual([fact]);
    await api.delete(`/bots/${botId}/chats/${chats[0].id}`);
    await say("/recall 6543", /Found 1 match in earlier chats[\s\S]*This chat/);
    await expect(quoted("This chat")).toHaveCount(1);
    await expect(quoted(fact)).toHaveCount(1);
  });
  await proof("deleted");

  await step("with memory off for the bot, the search refuses", async () => {
    await api.patch(`/bots/${botId}`, { memoryEnabled: false });
    await say(`/recall ${word}`, /Memory is off for this bot, so past chats cannot be searched\./);
    expect((await api.get(`/bots/${botId}`)).memoryEnabled).toBe(false);
  });
  await proof("off");
});
