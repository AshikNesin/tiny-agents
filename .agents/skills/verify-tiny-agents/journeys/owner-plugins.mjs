// Feature: owner-plugins (features/owner-plugins.md). A plugin the owner adds as a
// folder on the server: nothing runs until its files are approved in Settings, then
// its server half answers and its page half brings a link and a page.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { journey, expect } from "../scripts/lib.mjs";

const EXAMPLE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../docs/examples/plugins/hello",
);

const BROKEN = `import { Card, defineWebPlugin, Nav, Pages, SettingsSections } from "@tiny-agents/app";
const Page = () => <Card>Never drawn</Card>;
export default defineWebPlugin({
  id: "broken",
  give: [
    Nav.give({ group: "primary", label: "Broken", to: "/broken" }),
    Nav.give({ group: "library", label: "Broken", to: "/broken" }),
    Pages.give({ paths: ["/broken"], page: Page }),
    SettingsSections.give({ id: "broken", label: "Broken card", group: "System", card: Page }),
  ],
});
`;

await journey("owner-plugins", async ({ page, step, proof, cleanup, api, stamp }) => {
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
    await expect(
      settings.getByText("Hello from your own plugin.", { exact: false }).first(),
    ).toBeVisible();
    expect((await page.request.get("/api/v1/p/hello/greet")).status()).toBe(404);
    await expect(page.getByRole("link", { name: "Hello", exact: true })).toHaveCount(0);
    await proof("waiting");
  });

  await step("approving it starts the server half", async () => {
    await settings.getByRole("button", { name: "Approve and run" }).click();
    await expect(settings.getByText("Running")).toBeVisible();
    await expect(settings.getByText("hello_greet")).toBeVisible();
    const greeted = await page.request.get("/api/v1/p/hello/greet");
    expect(await greeted.json()).toEqual({ message: "Hello from your own plugin." });
  });

  await step("its link and page join the app without a reload", async () => {
    await page.getByRole("link", { name: "Hello", exact: true }).click({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Hello", level: 1 })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Hello from your own plugin.")).toBeVisible();
    await proof("page");
  });

  await step("a bot can use the tool it gives, after the owner allows the call", async () => {
    const name = `Plugin Tool Bot ${stamp}`;
    const { defaultModelId } = await api.get("/models");
    const bot = await api.post("/bots", { name, modelId: defaultModelId });
    cleanup(() => api.delete(`/bots/${bot.id}`));
    await page.goto(`/chats/${bot.id}`);
    const composer = page.getByPlaceholder(`Message ${name}`);
    await page.getByTestId("composer-add").click();
    await page.getByRole("menuitem", { name: "Write a greeting" }).click();
    await expect(composer).toHaveValue("Hello from your own plugin.");
    await composer.fill('/use hello_greet {"name":"Ada"}');
    await composer.press("Enter");
    await expect(page.getByRole("button", { name: "Always allow" })).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "Approve", exact: true }).click({ timeout: 30_000 });
    await expect(
      page
        .locator("main")
        .getByText("Echo: Hello, Ada, from your own plugin. That is greeting number 1."),
    ).toBeVisible({ timeout: 45_000 });
    await proof("tool");
  });

  await step("switching it off stops the server half", async () => {
    await page.goto("/settings/plugins");
    await settings.getByRole("button", { name: "Switch off" }).click();
    await expect(settings.getByText("Waiting for you")).toBeVisible();
    expect((await page.request.get("/api/v1/p/hello/greet")).status()).toBe(404);
    await expect(page.getByRole("link", { name: "Hello", exact: true })).toHaveCount(0, {
      timeout: 20_000,
    });
  });

  await step("a broken plugin leaves the app up, and the owner can switch it off", async () => {
    mkdirSync(path.join(folder, "broken"), { recursive: true });
    writeFileSync(path.join(folder, "broken", "web.tsx"), BROKEN);
    cleanup(async () => {
      await api.delete("/owner-plugins/broken/approval");
      rmSync(path.join(folder, "broken"), { recursive: true, force: true });
    });
    const { hash } = (await api.get("/owner-plugins")).plugins.find(({ id }) => id === "broken");
    await api.post("/owner-plugins/broken/approve", { hash });

    await page.goto("/tasks");
    await page.getByRole("link", { name: "Broken", exact: true }).click();
    await expect(page.getByText('The plugin "broken" stopped working')).toBeVisible();
    await proof("broken-page");
    await page.getByRole("link", { name: "Broken card" }).click();
    await expect(page.getByRole("heading", { name: "Broken card", level: 1 })).toBeVisible();
    await expect(page.getByText('The plugin "broken" stopped working')).toBeVisible();
    await proof("broken-card");
    await page.getByRole("button", { name: "Switch off plugin" }).click();
    await expect(page).toHaveURL(/\/settings\/plugins$/);
    await expect(settings.getByText("broken", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Broken", exact: true })).toHaveCount(0);
  });

  await step("deleting a plugin asks first, then removes it and its folder", async () => {
    await settings.getByRole("button", { name: "Delete broken" }).click();
    const asked = page.getByRole("alertdialog", { name: "Delete broken?" });
    await expect(asked).toBeVisible();
    await proof("delete-dialog");
    await asked.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(settings.getByText("broken", { exact: true })).toHaveCount(0);
    await expect(settings.getByText("hello", { exact: true })).toBeVisible();
    expect(existsSync(path.join(folder, "broken"))).toBe(false);
  });
});
