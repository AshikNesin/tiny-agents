import { test, expect } from "@playwright/test";
import { login } from "./helpers/login";

test("bot settings is one form, and the autonomy dial it saves comes back", async ({ page }) => {
  await login(page);

  const name = `Dial Probe ${Date.now()}`;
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

  await page.getByRole("button", { name: `${name} menu` }).click({ timeout: 15_000 });
  await page.getByRole("menuitem", { name: "Bot settings" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("tab")).toHaveCount(0);
  await expect(dialog.getByText(/yolo|reasoning/i)).toHaveCount(0);
  await expect(dialog.getByText("Model", { exact: true })).toHaveCount(0);

  const dial = dialog.getByRole("radiogroup", { name: "Works on its own" });
  await expect(dial.getByRole("radio", { name: "Do the safe part" })).toBeChecked();
  await dial.getByRole("radio", { name: "Suggest" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).not.toBeVisible({ timeout: 15_000 });

  await page.getByRole("button", { name: `${name} menu` }).click();
  await page.getByRole("menuitem", { name: "Bot settings" }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: "Suggest" })).toBeChecked();
});
