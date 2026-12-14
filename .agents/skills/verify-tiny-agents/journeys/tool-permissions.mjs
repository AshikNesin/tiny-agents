// Feature: tool-permissions (features/tool-permissions.md). A bot's stored
// Allow/Ask/Off (set through the API; the web has no control for it) applies:
// the approval card an Ask tool raises, Deny, Approve, Always allow (writes
// Allow back), and Off hiding the tool.
import { journey, expect, caps } from "../scripts/lib.mjs";

await journey("tool-permissions", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Perm Bot ${stamp}`;
  const composer = page.getByPlaceholder(`Message ${name}`, { exact: true });
  const card = page.getByText(`${name} wants to use the browser`);
  let botId;

  const send = async (text) => {
    await composer.fill(text);
    await composer.press("Enter");
  };
  const permission = async () => (await api.get(`/bots/${botId}`)).toolPermissions?.browser_run;
  const setPermission = async (value) => {
    await api.patch(`/bots/${botId}`, { toolPermissions: { browser_run: value } });
    await expect.poll(permission).toBe(value);
  };
  const settled = () =>
    expect(page.getByRole("button", { name: "Stop generating" })).toHaveCount(0, {
      timeout: 30_000,
    });

  await step("setup: create a faux bot through the API", async () => {
    const bot = await api.post("/bots", { name, modelId: "test-model" });
    botId = bot.id;
    cleanup(async () => {
      await api.delete(`/bots/${botId}`);
      expect((await api.get("/bots")).some((b) => b.id === botId)).toBe(false);
    });
    await page.goto(`/chats/${botId}`);
    await expect(composer).toBeVisible({ timeout: 15_000 });
  });

  await step("setup: set Use the browser (browser_run) to Ask through the API", async () => {
    await setPermission("ask");
  });

  await step("an Ask tool raises the approval card; Deny stops it", async () => {
    await send(`/browse 1 deny ${stamp}`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    for (const choice of ["Approve", "Deny", "Always allow", "Allow for every bot"])
      await expect(page.getByRole("button", { name: choice, exact: true })).toBeVisible();
    // Nothing runs until you answer: the bot waits on you and no browser step shows.
    await expect(
      page
        .getByRole("region", { name: "Bots" })
        .getByRole("link", { name: `${name}, 1 awaiting approval` }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Used the browser\b/ })).toHaveCount(0);
  });
  await proof("approval-card");
  await step("Deny: the card goes, the call is refused and the bot replies", async () => {
    await page.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(card).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(/owner denied this browser_run call/).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole("button", { name: /^Used the browser\b[^·]*· 1 failed/ }),
    ).toBeVisible();
    await settled();
    expect(await permission()).toBe("ask");
  });
  await proof("denied");

  await step("Approve: the card goes and the call runs once", async () => {
    await send(`/browse 1 approve ${stamp}`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(card).toHaveCount(0, { timeout: 15_000 });
    // It really ran. Without a browser the tool's own error comes back, which depends on the
    // host: none installed, or Playwright's Chromium missing from its cache (containers that
    // ship it elsewhere). With --local-sandbox the browser call goes to that sandbox, which has
    // no browser service. A host with Playwright's Chromium runs it: a line with no failure
    // (the denied call above reads "· 1 failed").
    const ran = caps.has("local-sandbox")
      ? /^Echo: fetch failed$/
      : /No browser is installed on the server|Could not read the version of \S*chrome/;
    const succeeded = page.getByRole("button", {
      name: /^Used the browser\b(?![^·]*· \d+ failed)/,
    });
    await expect(page.getByText(ran).or(succeeded).first()).toBeVisible({
      timeout: 30_000,
    });
    await settled();
    expect(await permission(), "Approve does not change the permission").toBe("ask");
  });
  await step("Always allow: approves and writes Allow back to the bot", async () => {
    await send(`/browse 1 always ${stamp}`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Always allow", exact: true }).click();
    await expect(card).toHaveCount(0, { timeout: 15_000 });
    await settled();
    await expect.poll(permission).toBe("allow");
  });
  await step("after Always allow the next call runs without a card", async () => {
    await send(`/browse 1 after ${stamp}`);
    await expect(page.getByText(new RegExp(`/browse 1 after ${stamp}`)).first()).toBeVisible();
    await settled();
    await expect(card).toHaveCount(0);
  });
  await proof("always-allowed");

  await step("Off hides the tool: no card, the call never runs", async () => {
    await setPermission("off");
    await send(`/browse 1 off ${stamp}`);
    await expect(page.getByText(`/browse 1 off ${stamp}`).first()).toBeVisible();
    await expect(page.getByText(/Unknown tool "browser_run"/).first()).toBeVisible({
      timeout: 30_000,
    });
    await settled();
    await expect(card).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: `Message ${name}` })).toBeVisible();
  });
  await proof("off");
});
