// Feature: owner-plugins (features/owner-plugins.md). A plugin the owner adds as a
// folder on the server: nothing runs until its files are approved in Settings, then
// its server half answers and its page half brings a link and a page.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { journey, expect } from "../scripts/lib.mjs";

const EXAMPLE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../docs/examples/plugins/hello",
);

await journey("owner-plugins", async ({ page, step, proof, cleanup, api }) => {
  const settings = page.getByRole("region", { name: "Your plugins" });
  let folder;

  await step("setup: copy the hello example into the server's plugins folder", async () => {
    folder = (await api.get("/owner-plugins")).folder;
    mkdirSync(folder, { recursive: true });
    cpSync(EXAMPLE, path.join(folder, "hello"), { recursive: true });
    cleanup(async () => {
      await api.delete("/owner-plugins/hello/approval");
      rmSync(path.join(folder, "hello"), { recursive: true, force: true });
    });
  });

  await step("Settings shows it waiting, with its source, and nothing runs yet", async () => {
    await page.goto("/settings/plugins");
    await expect(settings.getByText("hello", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(settings.getByText("Waiting for you")).toBeVisible();
    await expect(settings.getByText("Server and page")).toBeVisible();
    await settings.getByText("Read its 2 files").click();
    await expect(settings.getByText("Hello from your own plugin.", { exact: false })).toBeVisible();
    expect((await page.request.get("/api/v1/p/hello/greet")).status()).toBe(404);
    await expect(page.getByRole("link", { name: "Hello", exact: true })).toHaveCount(0);
    await proof("waiting");
  });

  await step("approving it starts the server half", async () => {
    await settings.getByRole("button", { name: "Approve and run" }).click();
    await expect(settings.getByText("Running")).toBeVisible();
    const greeted = await page.request.get("/api/v1/p/hello/greet");
    expect(await greeted.json()).toEqual({ message: "Hello from your own plugin." });
  });

  await step("after a reload its link and page are part of the app", async () => {
    await page.reload();
    await page.getByRole("link", { name: "Hello", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Hello", level: 1 })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Hello from your own plugin.")).toBeVisible();
    await proof("page");
  });

  await step("switching it off stops the server half", async () => {
    await page.goto("/settings/plugins");
    await settings.getByRole("button", { name: "Switch off" }).click();
    await expect(settings.getByText("Waiting for you")).toBeVisible();
    expect((await page.request.get("/api/v1/p/hello/greet")).status()).toBe(404);
  });
});
