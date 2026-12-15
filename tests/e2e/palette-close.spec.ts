import { test, expect } from "@playwright/test";
import { login } from "./helpers/login";

test("command palette closes on outside click", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("demo@example.com");
  await page.getByLabel(/password/i).fill("demo@example.com");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
  await page.goto("/chats");
  await expect(page).toHaveURL(/\/chats(\/[^/]+)?$/);

  await page.getByRole("button", { name: /^search/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await page.mouse.click(8, 300);
  await expect(dialog).not.toBeVisible();
});

test("browser Back closes the command palette and keeps the page", async ({ page }) => {
  await login(page);
  const url = page.url();

  await page.getByRole("button", { name: /^search/i }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await page.goBack();
  await expect(dialog).not.toBeVisible();
  expect(page.url()).toBe(url);
});
