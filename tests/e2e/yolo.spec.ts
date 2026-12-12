import { test, expect, type Page } from "@playwright/test";
import { login } from "./helpers/login";

async function createBot(page: Page, name: string) {
  await page
    .getByRole("button", { name: /new bot|create your first bot/i })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Test Model (faux)" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: /create bot/i }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 15_000 });
}

async function openToolGroups(page: Page, count: number) {
  const works = page.getByTestId("reply-work");
  await expect(works).toHaveCount(count, { timeout: 30_000 });
  for (const work of await works.all()) {
    await expect(work.locator('[data-slot="trace-line"][data-status="running"]')).toHaveCount(0, {
      timeout: 30_000,
    });
    const line = work.getByRole("button").first();
    if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
  }
}

test.describe("YOLO mode", () => {
  test.setTimeout(90_000);

  test("runs tools without asking while on, and asks again once off", async ({ page }) => {
    await login(page);
    const name = `Yolo ${Date.now()}`;
    await createBot(page, name);

    const chip = page.getByTestId("yolo-chip");
    const expectYolo = (on: boolean) =>
      expect(chip).toHaveAttribute("aria-pressed", String(on), { timeout: 15_000 });
    const card = page.getByText(`${name} wants to update own instructions`);
    await expectYolo(false);

    await chip.click();
    await page
      .getByRole("dialog", { name: "Turn on YOLO mode?" })
      .getByRole("button", { name: "Turn on", exact: true })
      .click();
    await expectYolo(true);

    await page.reload();
    await expectYolo(true);

    const composer = page.getByRole("textbox", { name: `Message ${name}` });
    await composer.fill("/improve");
    await composer.press("Enter");
    await openToolGroups(page, 1);
    await expect(page.getByText(/auto-approved \(YOLO\)/).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(card).toHaveCount(0);

    await chip.click();
    await expectYolo(false);

    await composer.fill("/improve");
    await composer.press("Enter");
    await expect(card).toBeVisible({ timeout: 30_000 });
  });
});
