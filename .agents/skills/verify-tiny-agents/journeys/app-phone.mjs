// Feature: account-shell (features/account-shell.md), on a phone: each page has one menu button,
// a Settings link opened straight from the address bar lands on its own section, and a
// watch's page keeps its title readable beside all of its header controls.
import { devices } from "@playwright/test";
import { journey, expect, login } from "../scripts/lib.mjs";

await journey("app-phone", async ({ page: desktop, step, cleanup, api, stamp }) => {
  const context = await desktop
    .context()
    .browser()
    .newContext({ ...devices["iPhone 13"], baseURL: process.env.TA_VERIFY_URL });
  cleanup(() => context.close());
  await context.route("https://feedbackbee.nesin.io/**", (route) => route.abort());
  const page = await context.newPage();
  const dir = `${process.env.TA_VERIFY_EVIDENCE}/app-phone`;
  await login(page);

  for (const path of ["/vault", "/memory", "/skills"]) {
    await step(`${path} shows one menu button`, async () => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("button", { name: "Open menu" })).toHaveCount(1);
    });
  }
  await page.screenshot({ path: `${dir}/one-menu.png` });

  await step("a Settings link opened directly stays on its section", async () => {
    await page.goto("/settings/notifications");
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page).toHaveURL(/\/settings\/notifications$/);
  });
  await page.screenshot({ path: `${dir}/settings-link.png` });

  await step("setup: a bot and a watch it keeps, via the API", async () => {
    const { defaultModelId } = await api.get("/models");
    const bot = await api.post("/bots", { name: `Watcher ${stamp}`, modelId: defaultModelId });
    cleanup(() => api.delete(`/bots/${bot.id}`));
    await api
      .post("/bots", { name: `Other ${stamp}`, modelId: defaultModelId })
      .then((other) => cleanup(() => api.delete(`/bots/${other.id}`)));
    const { task } = await api.post("/tasks/hand-over", {
      text: `Flight prices to Tokyo in March ${stamp}`,
      botId: bot.id,
      watch: true,
    });
    cleanup(() => api.delete(`/tasks/${task.id}`));
    await page.goto(`/tasks/${task.id}`);
  });

  await step("a watch's title keeps most of the header's width beside its controls", async () => {
    const title = page.getByRole("heading", { level: 1, name: /^Flight prices to Tokyo/ });
    await expect(title).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Make a webhook URL" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark done" })).toBeVisible();
    const box = await title.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(180);
  });
  await page.screenshot({ path: `${dir}/watch-header.png` });
});
