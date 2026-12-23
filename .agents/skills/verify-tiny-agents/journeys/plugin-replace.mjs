// Feature: owner-plugins (features/owner-plugins.md). A plugin's page at a
// built-in address takes that page's place without a reload; Settings is never
// replaced, and switching the plugin off brings the built-in page back.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { journey, expect } from "../scripts/lib.mjs";

const WEB = `import { defineWebPlugin, PageLayout, Pages } from "@tiny-agents/app";

function Mine() {
  return (
    <PageLayout title="My own home">
      <p>This page replaced a built-in one.</p>
    </PageLayout>
  );
}

export default defineWebPlugin({
  id: "my-home",
  give: [Pages.give({ paths: ["/tasks", "/settings/*"], page: Mine })],
});
`;

await journey("plugin-replace", async ({ page, step, proof, cleanup, api }) => {
  const mine = page.getByRole("heading", { name: "My own home", level: 1 });
  const settings = page.getByRole("region", { name: "Your plugins" });

  await step("setup: a plugin that gives a page for the home screen and for Settings", async () => {
    const { folder } = await api.get("/owner-plugins");
    cleanup(async () => {
      await api.delete("/owner-plugins/my-home/approval");
      rmSync(path.join(folder, "my-home"), { recursive: true, force: true });
    });
    mkdirSync(path.join(folder, "my-home"), { recursive: true });
    writeFileSync(path.join(folder, "my-home", "web.tsx"), WEB);
  });

  await step("before approval the home screen is the built-in one", async () => {
    await page.goto("/tasks");
    await expect(page.getByRole("main")).toBeVisible();
    await expect(mine).toHaveCount(0);
  });

  await step("once approved, its page is the home screen, with no reload", async () => {
    const { plugins } = await api.get("/owner-plugins");
    const { hash } = plugins.find((plugin) => plugin.id === "my-home");
    await api.post("/owner-plugins/my-home/approve", { hash });
    await expect(mine).toBeVisible({ timeout: 20_000 });
    await proof("replaced");
  });

  await step(
    "Settings is still the built-in page, and switching it off brings the home screen back",
    async () => {
      await page.goto("/settings/plugins");
      await expect(settings.getByText("my-home", { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(mine).toHaveCount(0);
      await settings.getByRole("button", { name: "Switch off" }).click();
      await expect(settings.getByText("Waiting for you")).toBeVisible();
      await page.goto("/tasks");
      await expect(page.getByRole("main")).toBeVisible();
      await expect(mine).toHaveCount(0);
    },
  );
});
