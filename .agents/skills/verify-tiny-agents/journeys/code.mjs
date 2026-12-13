// Feature: code (features/code.md). A coding thread's own page and a pull request's
// review page on the demo agent and the fake GitHub (`ta-verify up --demo-agent
// --fake-github`): a streamed turn, steer, queue, stop, the Changes and Pull request
// views, and a review whose findings go out with Request changes.
import { journey, expect } from "../scripts/lib.mjs";

const LOADED = { waitUntil: "domcontentloaded" };

await journey(
  "code",
  async ({ page, step, proof, cleanup, api, stamp }) => {
    let project;
    const ids = {};
    const threads = () => api.get("/code/threads");
    const composer = page.getByRole("textbox", { name: "Message Demo agent" });
    const transcript = page.getByTestId("code-transcript");
    const working = (id) => threads().then((all) => all.find((t) => t.id === id)?.working);
    const view = (name) =>
      page.getByRole("tablist", { name: "Code views" }).getByRole("tab", { name });
    const open = (id) => page.goto(`/code/t/${encodeURIComponent(id)}`, LOADED);
    const github = async (path, body) => {
      const app = process.env.TA_VERIFY_URL ?? "";
      if (!URL.canParse(app)) throw new Error(`TA_VERIFY_URL is not a URL: "${app}"`);
      const control = `http://127.0.0.1:${Number(new URL(app).port) + 3}`;
      const res = await fetch(control + path, {
        method: body === undefined ? "GET" : "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`fake GitHub ${path}: HTTP ${res.status} ${await res.text()}`);
      return res.json();
    };

    await step("setup: a project and three threads, one of them slow", async () => {
      project = await api.post("/code/projects", {
        repo: "acme/web",
        name: `web-${stamp}`,
        defaultInstanceId: "demo",
      });
      cleanup(() => api.delete(`/code/projects/${project.id}`));
      cleanup(async () => {
        for (const id of Object.values(ids)) {
          await api.delete(`/code/threads/${encodeURIComponent(id)}`);
        }
      });
      const start = async (message) =>
        (await api.post("/code/threads", { instanceId: "demo", projectId: project.id, message }))
          .threadId;
      ids.first = await start(`Note the release ${stamp} and commit it`);
      await expect.poll(() => working(ids.first), { timeout: 30_000 }).toBe(false);
      ids.second = await start(`Write the changelog ${stamp}`);
      await expect.poll(() => working(ids.second), { timeout: 30_000 }).toBe(false);
      ids.slow = await start(`slow: tidy the README ${stamp}`);
      expect(ids.first).not.toContain(":");
    });

    await step("/code and /code/new go to Home", async () => {
      await page.goto("/code", LOADED);
      await expect(page).toHaveURL(/\/tasks$/);
      await page.goto("/code/new", LOADED);
      await expect(page).toHaveURL(/\/tasks$/);
    });

    await step(
      "a thread's page has its title and a way back to Home, and no Code sidebar",
      async () => {
        await open(ids.first);
        await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Code", {
          timeout: 20_000,
        });
        await expect(page.getByRole("link", { name: "Back to Home" })).toHaveAttribute(
          "href",
          "/tasks",
        );
        await expect(transcript.getByText(/^Done\. I noted/)).toBeVisible({ timeout: 20_000 });
        await expect(page.getByRole("navigation", { name: "Threads" })).toHaveCount(0);
      },
    );
    await proof("thread");

    await step("open the working thread: its tool call streams", async () => {
      await open(ids.slow);
      await expect(transcript.getByText("ls", { exact: true }).first()).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId("code-composer-hint")).toHaveText(
        "Enter steers · Alt+Enter queues · Esc stops",
      );
    });

    await step("Enter steers the running turn; Alt+Enter queues", async () => {
      await composer.click();
      await page.keyboard.type(`steer-${stamp}`);
      await page.keyboard.press("Enter");
      await expect(transcript.getByText(`steer-${stamp}`, { exact: true })).toBeVisible();
      expect(await working(ids.slow)).toBe(true);
      await page.keyboard.type(`later-${stamp}`);
      await page.keyboard.press("Alt+Enter");
      await expect(page.getByTestId("code-queued")).toContainText(`later-${stamp}`);
    });
    await proof("steer-and-queue");

    await step("cancel the queued message, then Escape twice stops the agent", async () => {
      await page.getByRole("button", { name: "Cancel queued message" }).click();
      await expect(page.getByTestId("code-queued")).toHaveCount(0);
      await composer.click();
      await page.keyboard.press("Escape");
      await expect(composer).not.toBeFocused();
      await page.keyboard.press("Escape");
      await expect.poll(() => working(ids.slow), { timeout: 15_000 }).toBe(false);
      await expect(transcript.getByText("Stopped.")).toBeVisible();
    });
    await proof("stopped");

    await step("Changes shows the branch's changes", async () => {
      await open(ids.first);
      await view("Changes").click();
      await expect(view("Changes")).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("NOTES.md").first()).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(`Note the release ${stamp}`).first()).toBeVisible();
    });
    await proof("changes");

    await step("Pull request shows one commit ahead, ready to publish", async () => {
      await view("Pull request").click();
      await expect(page.getByText(/Ready for a pull request\. 1 commit on/)).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByRole("button", { name: /Create (draft )?PR/ })).toBeVisible();
    });

    let reviewId;
    await step("a pull request opened for review lands on its review page", async () => {
      await api.post(`/code/threads/${encodeURIComponent(ids.first)}/publish`, {});
      const pull = (await threads()).find((t) => t.id === ids.first).pr;
      await github(`/pulls/${pull.number}`, { author: "maria" });
      await page.goto(`/code/review?pr=${encodeURIComponent(pull.url)}`, LOADED);
      await expect(page).toHaveURL(/\/reviews\/[^/]+$/, { timeout: 30_000 });
      reviewId = decodeURIComponent(new URL(page.url()).pathname.split("/").pop());
      cleanup(() => api.post(`/code/reviews/${encodeURIComponent(reviewId)}/archive`, {}));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(/\S/, {
        timeout: 20_000,
      });
      await expect(page.getByText(`acme/web#${pull.number} by maria`)).toBeVisible();
      await expect(page.getByRole("link", { name: /Open on GitHub/ })).toHaveAttribute(
        "href",
        pull.url,
      );
    });

    await step("the old /code/reviews link goes to the same page", async () => {
      await page.goto(`/code/reviews/${encodeURIComponent(reviewId)}`, LOADED);
      await expect(page).toHaveURL(new RegExp(`/reviews/${encodeURIComponent(reviewId)}$`));
    });

    await step("the agent reviews it: a brief and findings, nothing posted", async () => {
      await page.getByRole("button", { name: "Review with the agent" }).click();
      await expect(page.getByTestId("code-review-brief")).toContainText("Adds NOTES.md", {
        timeout: 40_000,
      });
      await expect(page.getByTestId("code-finding")).toHaveCount(2);
    });
    await proof("review");

    await step("add one finding to your review and dismiss the other", async () => {
      await page.getByTestId("code-finding").first().getByRole("button").first().click();
      await page.getByRole("button", { name: "Add to my review" }).click();
      await expect(page.getByTestId("code-finding")).toHaveCount(1, { timeout: 20_000 });
      await page.getByTestId("code-finding").first().getByRole("button").first().click();
      await page.getByRole("button", { name: "Dismiss" }).click();
      await expect(page.getByTestId("code-finding")).toHaveCount(0, { timeout: 20_000 });
      await expect(page.getByText("in your review")).toBeVisible();
    });

    await step("Request changes sends what to change with the added finding", async () => {
      await page.getByRole("button", { name: /^Request changes on/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("textbox", { name: "What to change" }).fill(`Date it ${stamp}`);
      await dialog.getByRole("button", { name: "Send" }).click();
      await expect(page).toHaveURL(/\/tasks$/, { timeout: 20_000 });
      const state = await github("/state");
      expect(state.submitted.at(-1).event).toBe("REQUEST_CHANGES");
      expect(JSON.stringify(state.submitted.at(-1).comments)).toContain(
        "Say when the release happened",
      );
    });
  },
  { requires: ["demo-agent", "fake-github", "local-sandbox"] },
);
