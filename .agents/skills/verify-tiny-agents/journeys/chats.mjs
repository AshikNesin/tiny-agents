// Feature: chats (features/chats.md). Create bot, streamed faux reply, a folded reply, Run again
// and Edit on the last message, the key list, a question marked beside the bot in the sidebar, reload, the header with no New chat,
// and an old chat found in the palette.
import { journey, expect } from "../scripts/lib.mjs";

await journey("chats", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Verify Bot ${stamp}`;
  const composer = page.getByPlaceholder(new RegExp(`(?:ask|message) ${name}`, "i"));
  let botId;

  await step("open New bot dialog: one form with the autonomy dial, no model picker", async () => {
    const empty = page.getByRole("button", { name: /create your first bot/i });
    if (await empty.isVisible()) await empty.click();
    else
      await page
        .getByRole("button", { name: /new bot/i })
        .first()
        .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(
      page.getByRole("dialog").getByRole("radiogroup", { name: "Works on its own" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("dialog").getByRole("button", { name: "Test Model (faux)" }),
    ).toHaveCount(0);
  });
  await step("create the bot", async () => {
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: /create bot/i }).click();
    await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("link", { name: new RegExp(name, "i") }).first()).toBeVisible();
    const made = (await api.get("/bots")).find((b) => b.name === name);
    botId = made?.id;
    expect(botId, "bot row exists in GET /bots").toBeTruthy();
    expect(made.modelId, "a new bot takes the default (faux) model").toBe("test-model");
    cleanup(async () => {
      await api.delete(`/bots/${botId}`);
      expect((await api.get("/bots")).some((b) => b.id === botId)).toBe(false);
    });
  });
  await step("send a message and get the streamed echo", async () => {
    await composer.fill(`hello ${stamp}`);
    await composer.press("Enter");
    await expect(page.getByText(`hello ${stamp}`).first()).toBeVisible();
    await expect(page.getByText(new RegExp(`Echo: hello ${stamp}`, "i")).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole("complementary", { name: "Sidebar" }).getByRole("listitem").first(),
    ).toContainText(`Echo: hello ${stamp}`);
  });
  await proof("reply");
  const blur = () => page.evaluate(() => document.activeElement?.blur());
  const transcriptText = () => page.locator("main").innerText();
  await step("a finished reply's tool calls and reasoning fold into one quiet line", async () => {
    await composer.fill("/trace");
    await composer.press("Enter");
    const work = page.getByTestId("reply-work").last();
    await expect(work).toContainText("Thought", { timeout: 30_000 });
    await expect(page.getByText("Let me look at your open tasks first.").first()).toBeVisible();
    await expect(page.getByText("Here is where things stand:").first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("button", { name: "Run this again" })).toHaveCount(1, {
      timeout: 20_000,
    });
  });
  await proof("folded");
  await step(
    "t runs the last message again from before it; the chat as it was becomes a past chat",
    async () => {
      await blur();
      await page.keyboard.press("t");
      await expect
        .poll(async () => (await api.get(`/bots/${botId}/chats`)).chats.length, { timeout: 20_000 })
        .toBe(1);
      // The rerun streams for seconds: wait for it to start and finish, or the next
      // step's e edits the old turn and its send rewinds to a turn that is gone.
      const replying = async () =>
        (await api.get("/bots")).find((b) => b.id === botId)?.replying ?? false;
      await expect.poll(replying, { timeout: 10_000, intervals: [100] }).toBe(true);
      await expect.poll(replying, { timeout: 30_000 }).toBe(false);
      await expect(page.getByText("Here is where things stand:").first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByRole("button", { name: "Run this again" })).toHaveCount(1, {
        timeout: 20_000,
      });
      await expect
        .poll(async () => (await transcriptText()).match(/\/trace/g)?.length ?? 0)
        .toBe(1);
    },
  );
  await step(
    "e puts the last message in the composer, and sending goes back to before it",
    async () => {
      await expect(page.getByRole("button", { name: "Edit this message" })).toHaveCount(1, {
        timeout: 20_000,
      });
      await blur();
      await page.keyboard.press("e");
      await expect(composer).toHaveValue("/trace");
      await expect(page.getByTestId("editing-banner")).toBeVisible();
      await composer.fill(`edited ${stamp}`);
      await composer.press("Enter");
      await expect(page.getByText(new RegExp(`Echo: edited ${stamp}`)).first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByTestId("editing-banner")).toHaveCount(0);
      expect(await transcriptText()).not.toContain("/trace");
    },
  );
  await proof("edited");
  await step("? lists the chat's keys", async () => {
    const keys = page.getByTestId("code-keys");
    // The composer can take focus back just after an edit; press again until the list opens.
    await expect(async () => {
      await blur();
      await page.keyboard.press("?");
      await expect(keys).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(keys).toContainText("Next bot that needs you");
    await expect(keys).toContainText("Edit your last message");
    await page.keyboard.press("Escape");
  });
  await step("a bot asking you a question says so beside its name in the sidebar", async () => {
    await composer.fill(`/ask ${stamp}`);
    await composer.press("Enter");
    const bots = page.getByRole("region", { name: "Bots" });
    await expect(bots.getByRole("link", { name: `${name}, 1 question for you` })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Dismiss" }).first().click();
    await expect(bots.getByRole("link", { name: /question for you/ })).toHaveCount(0, {
      timeout: 20_000,
    });
    await expect(bots.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  });
  await proof("sidebar");
  await step("reload keeps the transcript", async () => {
    await page.reload();
    await expect(page.getByText(new RegExp(`Echo: hello ${stamp}`, "i")).first()).toBeVisible({
      timeout: 15_000,
    });
  });
  await step("the header has Past chats and New chat, and n leaves the chat alone", async () => {
    await expect(page.getByRole("button", { name: "Past chats", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("n");
    await expect(page.getByText(new RegExp(`Echo: hello ${stamp}`, "i")).first()).toBeVisible();
  });
  await step("New chat leaves the old one in the header's Past chats and the palette", async () => {
    // New chat is off while the bot replies; wait for it rather than force the click.
    const newChat = page.getByRole("button", { name: "New chat", exact: true });
    await expect(newChat).toBeEnabled({ timeout: 30_000 });
    await newChat.click();
    await expect(page.getByText(new RegExp(`Echo: hello ${stamp}`, "i"))).toHaveCount(0, {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Past chats", exact: true }).click();
    await expect(page.getByRole("menuitem").first()).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    const palette = page.getByRole("dialog", { name: "Command palette" });
    // The shortcut can land before the shell listens: press until it opens.
    await expect(async () => {
      if (!(await palette.isVisible())) await page.keyboard.press("Control+k");
      await expect(palette).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await palette.getByRole("combobox").fill(`hello ${stamp}`);
    await palette
      .getByRole("group", { name: "Past chats" })
      .getByRole("option")
      .filter({ hasText: `hello ${stamp}` })
      .first()
      .click();
    await expect(page).toHaveURL(/\/history\//);
    await expect(page.getByText(new RegExp(`Echo: hello ${stamp}`, "i")).first()).toBeVisible();
    await expect(page.getByTestId("past-chat-footer")).toBeVisible();
  });
  await proof("history");
});
