// Feature: routines (features/routines.md). The editor's preview in the routine's own time zone and
// its interval floor, a paused routine, Run now on an `ask` routine (the bot's reply is posted into
// its chat), a `say` routine (the text itself is posted, no model), and a failed run, the one kind
// that gets a card in the chat, timed in the viewer's own zone.
import { journey, expect } from "../scripts/lib.mjs";

// The viewer's zone, pinned so the editor's prefilled "Time zone" is a known value and differs
// from the routines' Asia/Kolkata.
const VIEWER_ZONE = "America/New_York";
/** `HH:mm` of an instant on a 24-hour clock in `timeZone`. */
const clockIn = (iso, timeZone) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));

await journey(
  "routines",
  async ({ page, step, proof, cleanup, api, stamp }) => {
    const botName = `Routine Bot ${stamp}`;
    const name = `verify-routine-${stamp}`;
    const sayName = `verify-say-${stamp}`;
    const sayText = `Drink water ${stamp}`;
    const checkName = `verify-check-${stamp}`;
    let botId;
    let routineId;
    let sayId;
    let checkId;
    // A routine is a row of the Scheduled work list: anchor on its resume/pause switch.
    const card = (routine) =>
      page
        .getByRole("list", { name: "Scheduled work" })
        .getByRole("listitem")
        .filter({
          has: page.getByRole("switch", { name: new RegExp(`^(resume|pause) ${routine}$`, "i") }),
        });
    // Run now sits in the row's actions menu.
    const runNow = async (routine) => {
      await page.getByRole("button", { name: `Actions for ${routine}`, exact: true }).click();
      await page.getByRole("menuitem", { name: "Run now", exact: true }).click();
    };
    const messages = () => page.getByRole("region", { name: "Messages" });
    const runs = async (id) => (await api.get(`/routines/${id}/runs`)).runs;
    const recentRun = (routine) =>
      page.getByRole("region", { name: "Recent runs" }).getByRole("listitem").filter({
        hasText: routine,
      });
    const removeRoutine = (id) => async () => {
      const res = await page.request.delete(`/api/v1/routines/${id}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete routine ${res.status()}`);
    };

    // A delivered run pushes to the owner's phone when Pushover is configured.
    await step("guard: Pushover is not configured on this instance", async () => {
      expect((await api.get("/notifications/status")).state).toBe("not_configured");
    });
    await step("setup: a faux bot to own the routines (API)", async () => {
      const models = await api.get("/models");
      const bot = await api.post("/bots", { name: botName, modelId: models.defaultModelId });
      botId = bot.id;
      cleanup(() => api.delete(`/bots/${botId}`));
    });

    await step("editor: time zone prefilled with the viewer's, interval floor 60", async () => {
      await page.goto("/tasks?tab=scheduled");
      await expect(page.getByRole("tab", { name: /^Scheduled/, selected: true })).toBeVisible();
      await page
        .getByRole("button", { name: /new schedule/i })
        .first()
        .click();
      const dialog = page.getByRole("dialog", { name: "New schedule" });
      await dialog.getByRole("combobox", { name: "Bot" }).click();
      await page.getByRole("option", { name: botName }).click();
      await expect(dialog.getByRole("combobox", { name: "Each run" })).toContainText(
        "Ask the bot, post its reply",
      );
      await dialog.getByLabel(/^Name/).fill(name);
      await dialog.getByLabel("Prompt").fill("say the thing");
      await expect(dialog.getByLabel("Time zone")).toHaveValue(VIEWER_ZONE);
      await expect(dialog.getByRole("tab", { name: "Manual" })).toBeVisible();
      await expect(dialog.getByRole("tab", { name: "Webhook" })).toHaveCount(0);
      await dialog.getByRole("tab", { name: "Interval" }).click();
      await dialog.getByLabel("Interval minutes").fill("15");
      await expect(
        dialog.getByText("Interval must be 60 to 1440 minutes; add a check URL to run more often"),
      ).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
      // A check URL lowers the floor to 5 minutes.
      await dialog.getByLabel(/^Only when this changes/).fill("https://example.com/feed");
      await expect(dialog.getByText("Every 15 minutes", { exact: true })).toBeVisible();
      await dialog.getByLabel(/^Only when this changes/).fill("");
    });

    await step("editor: preview of the next 3 runs in the routine's own zone", async () => {
      const dialog = page.getByRole("dialog", { name: "New schedule" });
      await dialog.getByLabel("Interval minutes").fill("90");
      await dialog.getByLabel("Time zone").fill("Asia/Kolkata");
      await expect(dialog.getByText("Every 90 minutes", { exact: true })).toBeVisible();
      await expect(dialog.getByRole("listitem")).toHaveCount(3);
      // Asia/Kolkata is IST all year; the viewer's own zone (EST/EDT) is nowhere in the preview.
      for (const item of await dialog.getByRole("listitem").all()) {
        await expect(item).toHaveText(/^\w{3}, \d{2} \w{3} \d{4}, \d{2}:\d{2} IST$/);
      }
      await expect(dialog.getByRole("button", { name: "Create" })).toBeEnabled();
    });
    await proof("editor-preview");
    await step("cancel the editor", async () => {
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByRole("dialog")).not.toBeVisible();
    });

    await step("setup: the ask routine, paused (API), shows on the page as Paused", async () => {
      const routine = await api.post("/routines", {
        botId,
        name,
        prompt: "say the thing",
        schedule: { kind: "interval", minutes: 60 },
        tz: "Asia/Kolkata",
        enabled: false,
      });
      routineId = routine.id;
      cleanup(removeRoutine(routineId));
      expect(routine).toMatchObject({
        action: "ask",
        tz: "Asia/Kolkata",
        timeZone: "Asia/Kolkata",
      });
      await page.reload();
      await expect(card(name)).toBeVisible();
      await expect(card(name).getByText(`${botName} · Every hour`)).toBeVisible();
      await expect(card(name).getByText("Paused", { exact: true })).toBeVisible();
      await expect(card(name)).not.toContainText("Messaged you");
    });

    await step("Run now: the run is delivered and listed as manual", async () => {
      await runNow(name);
      await expect(page.getByText("Run started")).toBeVisible();
      await expect
        .poll(async () => (await runs(routineId)).map((r) => `${r.trigger}:${r.status}`), {
          timeout: 60_000,
        })
        .toEqual(["manual:delivered"]);
      const [run] = await runs(routineId);
      // The faux model echoes the run prompt, labelled with the routine's zone.
      expect(run.output).toMatch(/^Echo: \[Routine "/);
      expect(run.output).toContain(`${name}`);
      expect(run.output).toContain("(Asia/Kolkata)");
      expect(run.output).toContain("The owner started it by hand.");
      expect(run.output).toContain("say the thing");
      const recent = recentRun(name);
      await expect(recent.getByText("sent you a message")).toBeVisible({ timeout: 30_000 });
      await expect(recent).toContainText("manual");
      await expect(recent).toContainText("Echo: [Routine");
    });
    await proof("run-now");

    await step("bot chat: the reply is the bot's message under the routine's name", async () => {
      await page.goto(`/chats/${botId}`);
      const message = messages().getByText(/^Echo: \[Routine "/);
      await expect(message).toBeVisible({ timeout: 30_000 });
      await expect(
        messages()
          .getByRole("paragraph")
          .filter({ hasText: new RegExp(`^${name}$`) }),
      ).toBeVisible();
      await expect(messages()).toContainText("say the thing");
      // Rendered, not raw markdown; and a delivered run gets no run card.
      await expect(messages().getByText(`**${name}**`)).toHaveCount(0);
      await expect(page.getByTestId("routine-runs")).toHaveCount(0);
    });
    await proof("chat-line");

    await step("a say routine posts its text as-is, with no model call", async () => {
      const routine = await api.post("/routines", {
        botId,
        name: sayName,
        prompt: sayText,
        action: "say",
        schedule: { kind: "manual" },
        tz: "Asia/Kolkata",
      });
      sayId = routine.id;
      cleanup(removeRoutine(sayId));
      await page.goto("/tasks?tab=scheduled");
      await expect(card(sayName)).toContainText(
        `${botName} · Only when run by hand or by its webhook`,
      );
      await expect(card(sayName)).toContainText("Runs when you start it");
      await runNow(sayName);
      await expect(page.getByText("Run started")).toBeVisible();
      await expect
        .poll(async () => (await runs(sayId)).map((r) => `${r.trigger}:${r.status}`), {
          timeout: 30_000,
        })
        .toEqual(["manual:delivered"]);
      const [run] = await runs(sayId);
      expect(run.output).toBe(sayText);
      expect(run.conversationId).toBeNull(); // no conversation ran
      await page.goto(`/chats/${botId}`);
      await expect(
        messages()
          .getByRole("paragraph")
          .filter({ hasText: new RegExp(`^${sayName}$`) }),
      ).toBeVisible({
        timeout: 30_000,
      });
      await expect(messages().getByText(sayText, { exact: true })).toBeVisible();
      await expect(messages().getByText(`Echo: ${sayText}`)).toHaveCount(0);
    });
    await proof("say-line");

    // A check URL on a private address is refused before any run starts: a real failed run.
    await step("a failed run: Run now reports it, the card asks for attention", async () => {
      const routine = await api.post("/routines", {
        botId,
        name: checkName,
        prompt: "tell me what changed",
        schedule: { kind: "manual" },
        tz: "Asia/Kolkata",
        check: { url: "http://127.0.0.1:9/feed" },
      });
      checkId = routine.id;
      cleanup(removeRoutine(checkId));
      await page.goto("/tasks?tab=scheduled");
      await expect(card(checkName)).toBeVisible();
      await runNow(checkName);
      await expect(
        page.getByText(/^Not started: The check URL could not be fetched/),
      ).toBeVisible();
      const [run] = await runs(checkId);
      expect(run).toMatchObject({ trigger: "manual", status: "failed" });
      expect(run.error).toMatch(/^The check URL could not be fetched/);
      await page.reload();
      await expect(card(checkName)).toContainText("Needs attention");
      await expect(card(checkName)).toContainText(
        "The last run went wrong. It pauses after 3 in a row.",
      );
      const recent = recentRun(checkName);
      await expect(recent.getByText("failed", { exact: true })).toBeVisible();
      await expect(recent).toContainText("The check URL could not be fetched");
    });

    await step(
      "bot chat: only the failed run gets a card, timed in the viewer's zone",
      async () => {
        const [run] = await runs(checkId);
        await page.goto(`/chats/${botId}`);
        const cards = page.getByTestId("routine-runs");
        await expect(cards).toHaveCount(1, { timeout: 30_000 });
        const line = cards.filter({ hasText: checkName });
        const button = line.getByRole("button");
        await expect(button).toContainText("failed");
        await expect(button).toContainText(clockIn(run.finishedAt, VIEWER_ZONE));
        await button.click();
        const detail = line.getByTestId("routine-run");
        await expect(detail).toHaveAttribute("data-status", "failed");
        await expect(detail).toContainText("run now");
        await expect(detail).toContainText("The check URL could not be fetched");
        await expect(line.getByRole("link", { name: "Open schedules" })).toBeVisible();
      },
    );
    await proof("failed-card");
  },
  { contextOptions: { timezoneId: VIEWER_ZONE } },
);
