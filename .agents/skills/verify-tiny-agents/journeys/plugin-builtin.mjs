// Feature: owner-plugins (features/owner-plugins.md). A built-in plugin is rebuilt
// from its shipped source with the owner's files laid over it: a page change shows
// without a reload, a server change answers without a restart, the rest of the
// plugin still works, and switching it off brings the shipped plugin back.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { journey, expect } from "../scripts/lib.mjs";

const MEMORY = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../apps/web/src/core-plugins/memory",
);
const SHIPPED = path.join(MEMORY, "web.tsx");
const ROUTES = "server/memories.routes.ts";
const GREETING = `router.hono.get("/memory/greeting", (c) => c.json({ said: "hello from a changed built-in" }));

export default router.hono;`;

await journey("plugin-builtin", async ({ page, step, proof, cleanup, api }) => {
  const link = (name) => page.getByRole("link", { name, exact: true });
  const settings = page.getByRole("region", { name: "Your plugins" });
  const greeting = () =>
    page.evaluate(async () => {
      const response = await fetch("/api/v1/memory/greeting");
      return { status: response.status, body: response.ok ? await response.json() : null };
    });

  await step("setup: the owner's copy of memory/web.tsx renames its link", async () => {
    const { folder } = await api.get("/owner-plugins");
    cleanup(async () => {
      await api.delete("/owner-plugins/memory/approval");
      rmSync(path.join(folder, "memory"), { recursive: true, force: true });
    });
    mkdirSync(path.join(folder, "memory"), { recursive: true });
    writeFileSync(
      path.join(folder, "memory", "web.tsx"),
      readFileSync(SHIPPED, "utf8").replace('label: "Memory"', 'label: "What I remember"'),
    );
    mkdirSync(path.join(folder, "memory", "server"), { recursive: true });
    writeFileSync(
      path.join(folder, "memory", ROUTES),
      readFileSync(path.join(MEMORY, ROUTES), "utf8").replace(
        "export default router.hono;",
        GREETING,
      ),
    );
  });

  await step("the shipped link shows until the change is approved", async () => {
    await page.goto("/settings/plugins");
    await expect(link("Memory")).toBeVisible();
    expect((await greeting()).status).toBe(404);
  });

  await step(
    "once approved, the link changes with no reload and the shipped page still works",
    async () => {
      const { plugins } = await api.get("/owner-plugins");
      const { hash } = plugins.find((plugin) => plugin.id === "memory");
      await api.post("/owner-plugins/memory/approve", { hash });
      await expect(link("What I remember")).toBeVisible({ timeout: 20_000 });
      await expect(link("Memory")).toHaveCount(0);
      await link("What I remember").click();
      await expect(page.getByRole("heading", { name: "Memory", level: 1 })).toBeVisible();
      await proof("changed");
      expect(await greeting()).toEqual({
        status: 200,
        body: { said: "hello from a changed built-in" },
      });
    },
  );

  await step(
    "Settings names it as a change to a built-in, and switching it off brings the shipped link back",
    async () => {
      await page.goto("/settings/plugins");
      await expect(settings.getByText("Your changes to a built-in plugin")).toBeVisible({
        timeout: 15_000,
      });
      await settings.getByRole("button", { name: "Switch off" }).click();
      await expect(link("Memory")).toBeVisible({
        timeout: 20_000,
      });
      await expect(link("What I remember")).toHaveCount(0);
      expect((await greeting()).status).toBe(404);
    },
  );
});
