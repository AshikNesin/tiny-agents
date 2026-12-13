// Feature: code (features/code.md), on a phone: a thread's page shows no key hints, the
// branch line stays on screen, and the Code views tabs fit on one line.
import { devices } from "@playwright/test";
import { journey, expect, login } from "../scripts/lib.mjs";

const LOADED = { waitUntil: "domcontentloaded" };

await journey(
  "code-phone",
  async ({ page: desktop, step, cleanup, api, stamp }) => {
    const context = await desktop
      .context()
      .browser()
      .newContext({ ...devices["iPhone 13"], baseURL: process.env.TA_VERIFY_URL });
    cleanup(() => context.close());
    await context.route("https://feedbackbee.nesin.io/**", (route) => route.abort());
    const page = await context.newPage();
    const dir = `${process.env.TA_VERIFY_EVIDENCE}/code-phone`;
    const proof = (label) => page.screenshot({ path: `${dir}/${label}.png` });
    const noKeyHints = () => expect(page.locator("kbd:visible")).toHaveCount(0);
    let thread;

    await step("setup: a project thread with a long branch name", async () => {
      const project = await api.post("/code/projects", {
        repo: "acme/web",
        name: `web-${stamp}`,
        defaultInstanceId: "demo",
      });
      cleanup(() => api.delete(`/code/projects/${project.id}`));
      thread = (
        await api.post("/code/threads", {
          instanceId: "demo",
          projectId: project.id,
          message: `Write the changelog for the next version of the release notes page ${stamp}`,
        })
      ).threadId;
      cleanup(() => api.delete(`/code/threads/${encodeURIComponent(thread)}`));
      await expect
        .poll(async () => (await api.get("/code/threads")).find((t) => t.id === thread)?.working, {
          timeout: 30_000,
        })
        .toBe(false);
      await login(page);
    });

    await step(
      "the thread's branch line stays on screen; the page shows no key hints",
      async () => {
        await page.goto(`/code/t/${encodeURIComponent(thread)}`, LOADED);
        const branch = page.getByLabel("Branch");
        await expect(branch).toBeVisible({ timeout: 20_000 });
        const box = await branch.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
        await expect(
          page
            .getByTestId("code-transcript")
            .getByText(/^Done\./)
            .first(),
        ).toBeVisible({
          timeout: 20_000,
        });
        await expect(page.getByTestId("code-composer")).toBeVisible();
        await noKeyHints();
      },
    );
    await proof("thread");

    await step("the Code views tabs fit on one line", async () => {
      const tabs = page.getByRole("tablist", { name: "Code views" }).getByRole("tab");
      await expect(tabs.first()).toBeVisible({ timeout: 20_000 });
      const heights = await tabs.evaluateAll((all) => all.map((t) => t.scrollHeight));
      for (const h of heights) expect(h).toBeLessThanOrEqual(32);
      const last = await tabs.last().boundingBox();
      expect(last.x + last.width).toBeLessThanOrEqual(page.viewportSize().width);
      await tabs.filter({ hasText: "Changes" }).tap();
      await noKeyHints();
    });
    await proof("views");
  },
  { requires: ["demo-agent", "fake-github"] },
);
