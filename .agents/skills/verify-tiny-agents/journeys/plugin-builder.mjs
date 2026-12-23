// Feature: owner-plugins (features/owner-plugins.md). A bot writes a plugin with
// write_plugin. The owner allows the tool once in the chat; after that what the
// bot writes runs at once, and the chat shows the plugin under the step.
import { rmSync } from "node:fs";
import path from "node:path";
import { journey, expect } from "../scripts/lib.mjs";

await journey("plugin-builder", async ({ page, step, proof, cleanup, api, stamp }) => {
  const name = `Builder Bot ${stamp}`;
  const composer = page.getByPlaceholder(`Message ${name}`);
  const transcript = page.locator("main");
  const card = page.getByRole("region", { name: "Plugin greeter" });
  const greet = async () => (await page.request.get("/api/v1/p/greeter/")).json();
  let botId;

  const say = async (text, reply, answer) => {
    await page.goto(`/chats/${botId}`);
    await composer.fill(text);
    await composer.press("Enter");
    if (answer) {
      await page.getByRole("button", { name: answer, exact: true }).click({ timeout: 30_000 });
    }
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

  await step("the owner allows the tool once; the plugin the bot writes runs at once", async () => {
    await say(
      "/plugin greeter first",
      /The plugin "greeter" is saved and running\./,
      "Always allow",
    );
    expect(await greet()).toEqual({ message: "first" });
    await expect(card.getByText("Running")).toBeVisible({ timeout: 15_000 });
    await card.getByText("Read its file").click();
    await expect(card.getByText('message: "first"', { exact: false })).toBeVisible();
    await proof("chat-card");
  });

  await step("a change runs at once too, with no question this time", async () => {
    await api.post(`/bots/${botId}/reset`);
    await say("/plugin greeter second", /The plugin "greeter" is saved and running\./);
    expect(await greet()).toEqual({ message: "second" });
  });

  await step(
    "the owner undoes that change from the chat, and the first version runs again",
    async () => {
      await card.getByRole("button", { name: "Undo last change" }).click();
      await expect(page.getByText("Went back one version.")).toBeVisible();
      expect(await greet()).toEqual({ message: "first" });
      await expect(card.getByRole("button", { name: "Undo last change" })).toHaveCount(0);
      await proof("undone");
    },
  );

  await step("the owner switches it off from the chat", async () => {
    await card.getByRole("button", { name: "Switch off" }).click();
    await expect(card.getByText("Waiting for you")).toBeVisible();
    expect((await page.request.get("/api/v1/p/greeter/")).status()).toBe(404);
  });

  await step("a bot deletes it, after the owner approves that one call", async () => {
    await say(
      '/use delete_plugin {"name":"greeter"}',
      /The plugin "greeter" is deleted, with its files and everything it saved\./,
      "Approve",
    );
    await proof("deleted");
    expect((await api.get("/owner-plugins")).plugins.map(({ id }) => id)).not.toContain("greeter");
    expect((await page.request.get("/api/v1/p/greeter/")).status()).toBe(404);
  });
});
