// Feature: dictation (features/dictation.md). Voice input in a bot chat composer: the mic
// streams a recorded English sentence and the Parakeet transcript lands in the composer.
import { existsSync } from "node:fs";
import { journey, expect } from "../scripts/lib.mjs";

const wav = process.env.TA_VERIFY_SPEECH_WAV;

await journey(
  "dictation",
  async ({ page, step, proof, cleanup, api, stamp }) => {
    const name = `Voice Bot ${stamp}`;
    const composer = page.getByPlaceholder(`Message ${name}`);
    await step("create a bot and open its chat", async () => {
      const bot = await api.post("/bots", { name, modelId: "test-model" });
      cleanup(() => api.delete(`/bots/${bot.id}`));
      await page.goto(`/chats/${bot.id}`);
      await expect(composer).toBeVisible();
      await composer.fill("Note:");
    });
    await step("start voice input and watch words arrive", async () => {
      await page.getByRole("button", { name: "Voice input", exact: true }).click();
      await expect(page.getByRole("button", { name: "Stop voice input", exact: true })).toBeVisible(
        {
          timeout: 120_000,
        },
      );
      await expect(composer).toHaveValue(/Note: However/i, { timeout: 60_000 });
      await proof("listening");
    });
    await step("stop and keep the final transcript", async () => {
      await expect(composer).toHaveValue(/lag behind/i, { timeout: 60_000 });
      await page.getByRole("button", { name: "Stop voice input", exact: true }).click();
      await expect(page.getByRole("button", { name: "Voice input", exact: true })).toBeVisible({
        timeout: 30_000,
      });
      await expect(composer).toHaveValue(/^Note: However, due to the slow communication/);
      await proof("transcribed");
    });
  },
  {
    requires: ["env:TA_VERIFY_SPEECH_WAV"],
    chromiumArgs: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav && existsSync(wav) ? wav : ""}`,
    ],
  },
);
