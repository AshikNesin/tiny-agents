import { test, expect, type Page } from "@playwright/test";
import { login } from "./helpers/login";

async function createBot(page: Page, name: string) {
  await page
    .getByRole("button", { name: /new bot|create your first bot/i })
    .first()
    .click();
  await page.getByLabel("Name").fill(name);
  await expect(page.getByRole("button", { name: /create bot/i })).toBeEnabled({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: /create bot/i }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 15_000 });
}

async function pickBot(page: Page, name: string) {
  await page.getByRole("combobox", { name: "Who takes it" }).click();
  await page.getByRole("option", { name }).click();
}

const section = (page: Page, name: string) =>
  page.getByRole("region", { name: new RegExp(`^${name}`) });

test.describe("Home", () => {
  test.setTimeout(120_000);

  test("hand a task to a bot, read its report on the task's page", async ({ page }) => {
    await login(page);
    const name = `Errands ${Date.now()}`;
    await createBot(page, name);

    await page.goto("/tasks");
    await pickBot(page, name);
    const title = `Book the flight ${Date.now()}`;
    await page.getByRole("textbox", { name: "What do you want done?" }).fill(title);
    await page.getByRole("button", { name: "Hand over" }).click();

    await page.getByRole("tab", { name: /^Activity/ }).click();
    const row = section(page, "Updates").getByRole("link", {
      name: new RegExp(`^${title}`),
    });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await row.click();

    await expect(page).toHaveURL(/\/tasks\/[^/]+$/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText(title).first()).toBeVisible();
    await expect(page.getByRole("textbox", { name: /reply/i })).toBeVisible();
  });

  test("a watch takes a first look and lists it under Activity, asking nothing of the owner", async ({
    page,
  }) => {
    await login(page);
    const name = `Lookout ${Date.now()}`;
    await createBot(page, name);

    await page.goto("/tasks");
    await pickBot(page, name);
    await page.getByRole("button", { name: "Watch", exact: true }).click();
    const title = `New invoices ${Date.now()}`;
    await page.getByRole("textbox", { name: "What do you want done?" }).fill(title);
    await page.getByRole("button", { name: "Start watching" }).click();

    await page.getByRole("tab", { name: /^Activity/ }).click();
    const row = page.getByRole("link", { name: new RegExp(`^${title}`) });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await page.getByRole("tab", { name: /^Needs you/ }).click();
    await expect(page.getByRole("link", { name: new RegExp(`^${title}`) })).toHaveCount(0);
  });
});
