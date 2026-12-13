// Feature: code (features/code.md). How threads are found from anywhere: the chat
// sidebar lists the threads that need you or still work, a row opens the thread, Code in
// the sidebar opens the list, and on a phone the drawer shows them and the project chat's menu
// button leads back to the list (`ta-verify up --demo-agent --fake-github`).
import { devices } from "@playwright/test";
import { journey, expect, login } from "../scripts/lib.mjs";

const LOADED = { waitUntil: "domcontentloaded" };
const OUT = process.env.TA_VERIFY_SHOTS;

await journey(
  "code-threads",
  async ({ page, step, proof, cleanup, api, stamp }) => {
    const projects = [];
    const threads = [];
    const shot = async (p, label) => {
      if (OUT) await p.screenshot({ path: `${OUT}/${label}.png` });
    };

    await step("setup: two projects with threads in each", async () => {
      for (const name of ["web", "api"]) {
        const project = await api.post("/code/projects", {
          repo: `acme/${name}`,
          name: `${name}-${stamp}`,
          defaultInstanceId: "demo",
        });
        cleanup(() => api.delete(`/code/projects/${project.id}`));
        projects.push(project);
      }
      const asks = [
        [0, "Fix the Safari export button"],
        [0, "Add a dark mode toggle, ask me first"],
        [0, "Speed up the search page"],
        [1, "Rate limit the login route"],
        [1, "Write the changelog for 2.0"],
      ];
      for (const [i, message] of asks) {
        const id = (
          await api.post("/code/threads", {
            instanceId: "demo",
            projectId: projects[i].id,
            message,
          })
        ).threadId;
        cleanup(() => api.delete(`/code/threads/${encodeURIComponent(id)}`));
        threads.push(id);
      }
      await expect
        .poll(
          async () => {
            const rows = await api.get("/code/threads");
            return threads.every(
              (id, i) => i === 1 || rows.find((t) => t.id === id)?.working === false,
            );
          },
          { timeout: 60_000 },
        )
        .toBe(true);
    });

    const onHome = (p, id) =>
      p
        .getByRole("region", { name: /^Needs you/ })
        .locator(`a[href="/code/t/${encodeURIComponent(id)}"]`);

    await step("desktop: Home lists the thread that needs you", async () => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto("/tasks", LOADED);
      const row = onHome(page, threads[1]);
      await expect(row).toBeVisible({ timeout: 20_000 });
      await expect(row).toContainText("asks you");
    });
    await proof("desktop-chat");
    await shot(page, "desktop-chat");

    await step("desktop: a thread there opens in Code", async () => {
      await onHome(page, threads[1]).click();
      await expect(page).toHaveURL(new RegExp(`/code/t/${threads[1]}$`));
      await expect(page.getByLabel("Branch")).toBeVisible({ timeout: 20_000 });
    });
    await proof("desktop-thread");
    await shot(page, "desktop-thread");

    await step("desktop: Code in the account menu opens the Code list", async () => {
      await page.goto("/chats", LOADED);
      await page.getByRole("button", { name: "Account and navigation" }).click();
      await page.getByRole("menuitem", { name: "Code" }).click();
      await expect(page).toHaveURL(/\/code(\/new)?$/);
      await expect(page.locator(`[data-thread="${threads[2]}"]`)).toBeVisible({ timeout: 20_000 });
    });
    await proof("desktop-home");
    await shot(page, "desktop-home");

    const context = await page
      .context()
      .browser()
      .newContext({ ...devices["iPhone 13"], baseURL: process.env.TA_VERIFY_URL });
    cleanup(() => context.close());
    await context.route("https://feedbackbee.nesin.io/**", (route) => route.abort());
    const phone = await context.newPage();

    await step("phone: Home lists the thread and the chat drawer opens", async () => {
      await login(phone);
      await phone.goto("/tasks", LOADED);
      await expect(onHome(phone, threads[1])).toBeVisible({ timeout: 20_000 });
      await phone.goto("/chats", LOADED);
      await phone.getByRole("button", { name: "Open menu" }).first().tap();
      const drawer = phone.getByRole("complementary", { name: "Sidebar" });
      await expect.poll(async () => (await drawer.boundingBox())?.x).toBe(0);
    });
    await shot(phone, "phone-chat-drawer");

    await step(
      "phone: the project chat's menu button opens the chat drawer, like a bot chat",
      async () => {
        await phone.goto(`/code/p/${encodeURIComponent(projects[0].id)}`, LOADED);
        await expect(phone).toHaveURL(/\/chats\//, { timeout: 20_000 });
        await phone.getByRole("button", { name: "Open menu" }).tap();
        const drawer = phone.getByRole("complementary", { name: "Sidebar" });
        await expect.poll(async () => (await drawer.boundingBox())?.x).toBe(0);
        await expect(drawer.getByRole("region", { name: "Projects" })).toBeVisible();
      },
    );
    await shot(phone, "phone-project-drawer");
  },
  { requires: ["demo-agent", "fake-github"] },
);
