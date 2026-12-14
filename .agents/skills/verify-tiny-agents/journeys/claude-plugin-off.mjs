// Feature: claude-plan (features/claude-plan.md), sub-feature claude-plugin-off. With PLUGINS
// unset (a plain `ta-verify up`), Settings → Models hides the Claude plan: Add models offers
// no Claude plan kind, and a saved Claude plan account says the plugin is off in place of its
// sign-in, fallback and max turns. The plugin-on side is the models journey (--plugins claude-code).
import { journey, expect, DEMO } from "../scripts/lib.mjs";

const LOADED = { waitUntil: "domcontentloaded" };

await journey("claude-plugin-off", async ({ page, step, proof, cleanup, api }) => {
  await step("the server runs without the claude-code plugin", async () => {
    const { plugins } = await api.get("/features");
    expect(plugins).not.toContain("claude-code");
    const status = await page.request.get("/api/v1/claude-code/status");
    expect(status.status()).toBe(404);
  });

  await step("Add models offers every kind but the Claude plan", async () => {
    await page.goto("/settings/models", LOADED);
    await page.getByRole("button", { name: "Add models" }).click();
    const dialog = page.getByRole("dialog", { name: "Add models" });
    await dialog.getByLabel("Kind").click();
    await expect(page.getByRole("option", { name: "Anthropic" })).toBeVisible();
    const kinds = await page.getByRole("option").allTextContents();
    expect(kinds).toEqual([
      "Detect automatically",
      "Anthropic",
      "OpenAI Chat",
      "OpenAI Responses",
      "Gemini",
      "Cloudflare AI Gateway",
    ]);
  });
  await proof("add-models-kinds");

  const stepUp = async () => {
    const res = await page.request.post("/api/v1/vault/step-up", {
      data: { password: DEMO.password },
    });
    if (!res.ok()) throw new Error(`step-up ${res.status()}`);
    return { "X-Vault-Step-Up": (await res.json()).data.token };
  };
  let planId;
  cleanup(async () => {
    if (!planId) return;
    const removed = await page.request.delete(`/api/v1/models/providers/${planId}`, {
      headers: await stepUp(),
    });
    if (!removed.ok()) throw new Error(`delete ${removed.status()}`);
  });

  await step("a Claude plan saved before says the plugin is off, with nothing to set", async () => {
    // Setup only: an account saved while the plugin was on (the UI no longer offers the kind).
    const created = await page.request.post("/api/v1/models/providers", {
      headers: await stepUp(),
      data: { kind: "claude-plan", models: [] },
    });
    if (!created.ok()) throw new Error(`create ${created.status()}`);
    planId = (await created.json()).data.id;
    await page.goto("/settings/models", LOADED);
    await page.getByRole("button", { name: "Claude plan", exact: true }).click();
    await expect(page.getByTestId("claude-plugin-off")).toHaveText(
      "The claude-code plugin is off, so this plan's models cannot run. Add claude-code to PLUGINS and restart to use them.",
    );
    await expect(page.getByRole("region", { name: "Claude plan engine" })).toHaveCount(0);
    await expect(page.getByTestId("claude-plan-sign-in")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Fallback model" })).toHaveCount(0);
    await expect(page.getByLabel("Max turns")).toHaveCount(0);
  });
  await proof("saved-plan-plugin-off");

  await step("after a reload the card still says so", async () => {
    await page.reload(LOADED);
    await page.getByRole("button", { name: "Claude plan", exact: true }).click();
    await expect(page.getByTestId("claude-plugin-off")).toBeVisible();
  });
});
