// Feature: past-chats (features/past-chats.md). Titles + counts, finding a past chat in the
// command palette by its title or last message, Continue (footer and actions menu), Back to
// current chat, and Delete chat with its confirmation. The web has no New chat: the journey
// starts one through the API, as the Android app does.
import { journey, expect } from "../scripts/lib.mjs";

await journey("past-chats", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Past Bot ${stamp}`;
  const composer = page.getByPlaceholder(`Message ${name}`);
  const first = `plan the trip ${stamp}`;
  const second = `and the hotels ${stamp}`;
  const third = `pack the bags ${stamp}`;
  const echo = (text) => page.getByText(`Echo: ${text}`).first();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  const found = palette.getByRole("group", { name: "Past chats" }).getByRole("option");
  const pastChats = async () => (await api.get(`/bots/${botId}/chats`)).chats;
  let botId;

  const say = async (text) => {
    await composer.fill(text);
    await composer.press("Enter");
    await expect(echo(text)).toBeVisible({ timeout: 45_000 });
    // Idle again before the next action.
    await expect(page.getByRole("button", { name: "Send message" })).toBeVisible({
      timeout: 30_000,
    });
  };
  const newChat = async () => {
    await api.post(`/bots/${botId}/reset`);
    await page.reload();
    await expect(composer).toBeVisible({ timeout: 15_000 });
  };
  const search = async (words) => {
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible();
    await palette.getByRole("combobox").fill(words);
  };
  const openPast = async (words, title) => {
    await search(words);
    await found.filter({ hasText: title }).click();
    await expect(page).toHaveURL(/\/history\//);
  };

  await step("setup: a bot of its own via the API", async () => {
    const { defaultModelId: defaultModel } = await api.get("/models");
    botId = (await api.post("/bots", { name, modelId: defaultModel })).id;
    cleanup(async () => {
      await api.delete(`/bots/${botId}`);
      expect((await api.get("/bots")).some((b) => b.id === botId)).toBe(false);
    });
    await page.goto(`/chats/${botId}`);
    await expect(composer).toBeVisible({ timeout: 15_000 });
  });

  await step("no past chats yet: the palette finds nothing by the words to come", async () => {
    await search(first);
    await expect(found).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(palette).toHaveCount(0);
  });

  await step("chat, then New chat: the old chat is listed under its first message", async () => {
    await say(first);
    await newChat();
    await expect(page.getByText(`Echo: ${first}`)).toHaveCount(0);
    await search(`Echo: ${first}`);
    const item = found.filter({ hasText: first });
    await expect(item).toHaveCount(1);
    // Faux mode makes no title side-call: the title is the first owner message.
    await expect(item).toContainText(name);
    const [row] = await pastChats();
    expect(row?.title).toBe(first);
    expect(row?.messageCount).toBe(2);
  });
  await proof("history-list");

  await step("open it: read-only view with title, Back to current chat returns", async () => {
    await found.filter({ hasText: first }).click();
    await expect(page).toHaveURL(/\/history\//);
    await expect(page.getByRole("heading", { name: new RegExp(first) })).toBeVisible();
    await expect(echo(first)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("past-chat-footer")).toContainText(`Past chat · ${first}`);
    await expect(composer).toHaveCount(0);
    await page.getByRole("button", { name: "Back to current chat" }).click();
    await expect(page).not.toHaveURL(/\/history\//);
    await expect(composer).toBeVisible();
  });

  await step("Continue this chat (footer): live again on the old conversation", async () => {
    await openPast(first, first);
    await expect(page.getByTestId("past-chat-footer")).toBeVisible();
    await page
      .getByTestId("past-chat-footer")
      .getByRole("button", { name: "Continue this chat" })
      .click();
    await expect(page.getByText(/Chat continued/)).toBeVisible();
    await expect(page).not.toHaveURL(/\/history\//);
    await expect(echo(first)).toBeVisible({ timeout: 15_000 });
    await say(second);
    // The continued chat left the list; nothing was empty to record.
    expect(await pastChats()).toHaveLength(0);
    await expect(
      page.getByRole("complementary", { name: "Sidebar" }).getByRole("listitem").first(),
    ).toContainText(`Echo: ${second}`);
  });
  await proof("continued");

  await step("a second New chat: the continued chat is listed again (4 messages)", async () => {
    await newChat();
    await say(third);
    await newChat();
    const chats = await pastChats();
    expect(chats.map((c) => c.title)).toEqual([third, first]);
    expect(chats.find((c) => c.title === first)?.messageCount).toBe(4);
  });

  await step("search by stamp lists both; Continue the newest via Past chat actions", async () => {
    await search(stamp);
    await expect(found).toHaveCount(2);
    await found.filter({ hasText: third }).click();
    await expect(echo(third)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Past chat actions" }).click();
    await page.getByRole("menuitem", { name: "Continue this chat" }).click();
    await expect(page).not.toHaveURL(/\/history\//);
    await expect(echo(third)).toBeVisible({ timeout: 15_000 });
    // Continuing from an empty fresh chat records nothing new.
    expect((await pastChats()).map((c) => c.title)).toEqual([first]);
  });

  await step("delete a past chat through the confirmation", async () => {
    await openPast(`Echo: ${second}`, first);
    await expect(echo(second)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Past chat actions" }).click();
    await page.getByRole("menuitem", { name: "Delete chat" }).click();
    const confirm = page
      .getByRole("alertdialog", { name: "Delete this chat?" })
      .or(page.getByRole("dialog", { name: "Delete this chat?" }));
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(`"${first}" is removed from ${name}'s chat history`);
    await proof("delete-confirm");
    await confirm.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Chat deleted")).toBeVisible();
    await expect(page).not.toHaveURL(/\/history\//);
    expect(await pastChats()).toHaveLength(0);
    // Nothing left to find: the palette has no past chat for the stamp.
    await search(stamp);
    await expect(found).toHaveCount(0);
    await page.keyboard.press("Escape");
  });
  await proof("deleted");
});
