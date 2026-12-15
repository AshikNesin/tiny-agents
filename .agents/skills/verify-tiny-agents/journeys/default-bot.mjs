// Feature: default-bot (features/default-bot.md). With no bot, Home asks for a first one
// instead of handing over; with bots, Auto hands work to one of them and never makes a
// bot; a bot made default from its sidebar menu is starred and picked first on Home.
import { journey, expect } from "../scripts/lib.mjs";

await journey("default-bot", async ({ page, step, proof, cleanup, api, stamp }) => {
  const box = () => page.getByRole("textbox", { name: "What do you want done?" });
  const picker = () => page.getByRole("combobox", { name: "Who takes it" });
  const names = [`Chief ${stamp}`, `Website ${stamp}`];
  const made = [];
  const madeTasks = [];
  cleanup(async () => {
    for (const id of madeTasks) await api.delete(`/tasks/${id}`).catch(() => {});
    for (const id of made) await api.delete(`/bots/${id}`).catch(() => {});
  });

  const handOver = async (text) => {
    const answer = page.waitForResponse(
      (r) => r.url().endsWith("/api/v1/tasks/hand-over") && r.request().method() === "POST",
    );
    await box().fill(text);
    await page.getByRole("button", { name: "Hand over", exact: true }).click();
    const body = (await (await answer).json()).data;
    madeTasks.push(body.task.id);
    return body;
  };

  if ((await api.get("/bots")).length === 0) {
    await step("with no bot, Home asks for a first one and hands nothing over", async () => {
      await page.goto("/tasks");
      await expect(page.getByText(/You have no bots yet/)).toBeVisible();
      await box().fill("Find a plumber");
      await expect(page.getByRole("button", { name: "Hand over", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Create your first bot" }).click();
      await expect(page.getByRole("dialog", { name: "New bot" })).toBeVisible();
      await page.keyboard.press("Escape");
    });
    await proof("no-bots");
  }

  await step("make two bots", async () => {
    const { defaultModelId } = await api.get("/models");
    for (const name of names) {
      made.push((await api.post("/bots", { name, modelId: defaultModelId })).id);
    }
  });

  await step("Auto hands the work to one of the bots and makes none", async () => {
    await page.goto("/tasks");
    await expect(picker()).toHaveText(/^Auto/);
    const before = (await api.get("/bots")).length;
    const handed = await handOver(`Find a plumber ${stamp}`);
    expect(made).toContain(handed.task.bot.id);
    expect(handed.routed).not.toBe("fallback");
    await expect(page.getByText(new RegExp(`^Handed to ${handed.task.bot.name}`))).toBeVisible();
    expect((await api.get("/bots")).length).toBe(before);
  });
  await proof("auto-routed");

  await step("make Chief default from its sidebar menu: starred", async () => {
    await page.getByRole("button", { name: `${names[0]} actions` }).click();
    await page.getByRole("menuitem", { name: "Make default" }).click();
    await expect(
      page.getByRole("link", { name: names[0] }).getByRole("img", { name: "Default bot" }),
    ).toBeVisible();
    await expect.poll(async () => (await api.get(`/bots/${made[0]}`)).isDefault).toBe(true);
  });

  await step("Home's picker starts on the default bot and hands work to it", async () => {
    await page.goto("/tasks");
    await expect(picker()).toHaveText(new RegExp(`^${names[0]}`));
    const handed = await handOver(`Plan my week ${stamp}`);
    expect(handed).toMatchObject({ routed: "chosen", task: { bot: { id: made[0] } } });
    await expect(page.getByText(`Handed to ${names[0]}`, { exact: true })).toBeVisible();
  });
  await proof("default-picked");
});
