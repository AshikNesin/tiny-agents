// Feature: owner-plugins (features/owner-plugins.md). A bot writes a plugin with
// write_plugin: nothing runs until the owner approves it in Settings, and a later
// change shows as a diff while the approved version keeps running.
import { rmSync } from "node:fs";
import path from "node:path";
import { journey, expect } from "../scripts/lib.mjs";

await journey("plugin-builder", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Builder Bot ${stamp}`;
  const composer = page.getByPlaceholder(`Message ${name}`);
  const transcript = page.locator("main");
  const settings = page.getByRole("region", { name: "Your plugins" });
  const changes = settings.getByRole("region", { name: "Changes since you approved it" });
  const greet = async () => (await page.request.get("/api/v1/p/greeter/")).json();
  let botId;

  const say = async (text, reply) => {
    await page.goto(`/chats/${botId}`);
    await composer.fill(text);
    await composer.press("Enter");
    await expect(transcript.getByText(reply).last()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("button", { name: "Send message" })).toBeVisible({
      timeout: 30_000,
    });
  };

  await step("setup: a bot of its own; every bot has the plugin builder", async () => {
    const { capabilities } = await api.get("/capabilities");
    expect(capabilities.map((capability) => capability.id)).toContain("plugin-builder");
    const { defaultModelId } = await api.get("/models");
    botId = (await api.post("/bots", { name, modelId: defaultModelId })).id;
    const { folder } = await api.get("/owner-plugins");
    cleanup(async () => {
      await api.delete("/owner-plugins/greeter/approval");
      rmSync(path.join(folder, "greeter"), { recursive: true, force: true });
      await api.delete(`/bots/${botId}`);
    });
  });

  await step("the bot writes a plugin; it waits for the owner and does not run", async () => {
    await say("/plugin greeter first", /Saved the plugin "greeter"\. Nothing in it runs yet\./);
    expect((await page.request.get("/api/v1/p/greeter/")).status()).toBe(404);
    await page.goto("/settings/plugins");
    await expect(settings.getByText("greeter", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(settings.getByText("Waiting for you")).toBeVisible();
    await settings.getByText("Read its file").click();
    await expect(settings.getByText('message: "first"', { exact: false })).toBeVisible();
  });

  await step("the owner approves it and it runs", async () => {
    await settings.getByRole("button", { name: "Approve and run" }).click();
    await expect(settings.getByText("Running")).toBeVisible();
    expect(await greet()).toEqual({ message: "first" });
  });

  await step(
    "the bot changes it; Settings shows the diff and the old version still runs",
    async () => {
      await api.post(`/bots/${botId}/reset`);
      await say("/plugin greeter second", /Saved the plugin "greeter"\./);
      await page.goto("/settings/plugins");
      await expect(settings.getByText("Changed, waiting for you")).toBeVisible({ timeout: 15_000 });
      await expect(changes.getByText("plugin.ts · changed")).toBeVisible();
      await expect(changes.locator("del")).toHaveText(
        '- return Response.json({ message: "first" });',
      );
      await expect(changes.locator("ins")).toHaveText(
        '+ return Response.json({ message: "second" });',
      );
      expect(await greet()).toEqual({ message: "first" });
      await proof("diff");
    },
  );

  await step("approving the change runs the new version", async () => {
    await settings.getByRole("button", { name: "Approve the change" }).click();
    await expect(settings.getByText("Running")).toBeVisible();
    await expect(changes).toHaveCount(0);
    expect(await greet()).toEqual({ message: "second" });
  });
});
