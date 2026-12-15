import { expect, type Page } from "@playwright/test";

export async function saveNewBot(page: Page, name: string): Promise<string> {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name").fill(name);
  const save = dialog.getByRole("button", { name: /create bot/i });
  await expect(save).toBeEnabled({ timeout: 15_000 });
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/api/v1/bots") && r.request().method() === "POST",
    ),
    save.click(),
  ]);
  expect(response.status(), "creating the bot failed").toBe(201);
  const { data } = (await response.json()) as { data: { id: string } };
  await expect(page).toHaveURL(new RegExp(`/chats/${data.id}$`));
  await expect(dialog).not.toBeVisible();
  return data.id;
}

export async function createBot(page: Page, name: string): Promise<string> {
  await page.getByRole("button", { name: /new bot/i }).click();
  return saveNewBot(page, name);
}
