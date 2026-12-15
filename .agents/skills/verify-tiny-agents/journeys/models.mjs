// Feature: models (features/models.md). Settings → Models on the faux run: the Faux account,
// Add models → Add a single model by id on a local OpenAI Chat endpoint behind step-up (no key,
// no network: a single model is added without listing the endpoint), the new account card,
// disabling and enabling the account, the default-models table, and the catalog.
import { journey, expect, DEMO } from "../scripts/lib.mjs";

const ACCOUNT = "Local test";
const MODEL_ID = "local-test-model";

await journey("models", async ({ page, step, proof, cleanup, api }) => {
  await step("open Settings → Models", async () => {
    await page.goto("/settings/models");
    await expect(page.getByText("Model providers")).toBeVisible();
    await expect(page.getByRole("button", { name: "Faux", exact: true })).toBeVisible();
  });
  await proof("models-tab");

  let accountId;
  cleanup(async () => {
    if (!accountId) return;
    // Deleting needs step-up: confirm with the demo password, then delete.
    const stepUp = await page.request.post("/api/v1/vault/step-up", {
      data: { password: DEMO.password },
    });
    if (!stepUp.ok()) throw new Error(`step-up ${stepUp.status()}`);
    const { token } = (await stepUp.json()).data;
    const removed = await page.request.delete(`/api/v1/models/providers/${accountId}`, {
      headers: { "X-Vault-Step-Up": token },
    });
    if (!removed.ok()) throw new Error(`delete ${removed.status()}`);
  });

  await step("add a single model on a local endpoint through the dialog", async () => {
    await page.getByRole("button", { name: "Add models" }).click();
    const dialog = page.getByRole("dialog", { name: "Add models" });
    await dialog.getByText("Advanced", { exact: true }).click();
    await dialog.getByLabel("Kind").click();
    await page.getByRole("option", { name: "OpenAI Chat" }).click();
    await dialog.getByRole("combobox", { name: "Endpoint" }).fill("http://127.0.0.1:9/v1");
    // A private endpoint needs no key.
    await dialog.getByRole("checkbox", { name: "Private or local endpoint" }).click();
    await dialog.getByRole("tab", { name: "Add a single model" }).click();
    await dialog.getByLabel("Model ID").fill(MODEL_ID);
    await dialog.getByLabel("Account name").fill(ACCOUNT);
    await proof("models-single-filled");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    // Step-up: adding an account asks for the password once.
    await page.getByLabel("Password").fill(DEMO.password);
    await page.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("button", { name: ACCOUNT, exact: true })).toBeVisible();
    const { accounts } = await api.get("/models/providers");
    const added = accounts.find((a) => a.name === ACCOUNT);
    accountId = added?.id;
    expect(added?.kind).toBe("openai-chat");
    expect(added?.models.map((m) => m.upstreamId)).toEqual([MODEL_ID]);
  });
  await proof("models-account-added");

  await step("open the account's card: its model and the default-models table", async () => {
    await page.getByRole("button", { name: ACCOUNT, exact: true }).click();
    await expect(page.getByText(MODEL_ID).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Default models" })).toBeVisible();
  });
  await proof("models-account-card");

  await step("disable and enable the account from its header", async () => {
    // The account's own switch, in its header (model rows have their own).
    const header = page.getByRole("region", { name: ACCOUNT, exact: true });
    await header.getByRole("button", { name: "Disable", exact: true }).first().click();
    await expect(header.getByText("Disabled", { exact: true }).first()).toBeVisible();
    const off = await api.get("/models");
    expect(off.models.find((m) => m.upstreamId === MODEL_ID)?.available).toBe(false);
    await header.getByRole("button", { name: "Enable", exact: true }).first().click();
    await expect(
      header.getByRole("button", { name: "Disable", exact: true }).first(),
    ).toBeVisible();
  });
  await proof("models-account-toggled");

  await step("the catalog lists the new model; the default stays the faux model", async () => {
    const { models, defaultModelId } = await api.get("/models");
    expect(models.some((m) => m.providerName === ACCOUNT && m.upstreamId === MODEL_ID)).toBe(true);
    expect(defaultModelId).toBe("test-model");
  });
});
