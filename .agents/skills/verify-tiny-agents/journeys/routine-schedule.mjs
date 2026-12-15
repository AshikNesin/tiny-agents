// Feature: routine-schedule (features/routine-schedule.md). A routine created in the editor fires
// on its own schedule (no Run now, no job action): a "once" slot 1-2 minutes ahead, in the routine's
// own time zone, is picked up by the one-minute `routines-tick` job, and the bot's reply lands in
// its chat as the bot's message; the run shows as `schedule` + "sent you a message" in Recent runs
// and the API. A second routine is edited in the editor (PATCH, a new time zone), paused/resumed
// from its card's switch, and deleted.
import { journey, expect } from "../scripts/lib.mjs";

// The viewer's zone: the editor prefills it, so the once routine runs on New York wall time.
const VIEWER_ZONE = "America/New_York";
/** `YYYY-MM-DDTHH:mm` wall clock of `ms` in `timeZone`, the editor's datetime-local value. */
function wallInput(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

await journey(
  "routine-schedule",
  async ({ page, step, proof, cleanup, api, stamp }) => {
    const botName = `Sched Bot ${stamp}`;
    const onceName = `verify-once-${stamp}`;
    const prompt = `scheduled check ${stamp}`;
    const editName = `verify-edit-${stamp}`;
    const edited = `verify-edited-${stamp}`;
    const editedPrompt = `edited prompt ${stamp}`;
    let botId;
    let onceId;
    let editId;
    let fireAt; // ms epoch of the once slot
    // A routine card has no landmark: anchor on its pause/resume switch.
    const card = (name) =>
      page
        .getByRole("switch", { name: new RegExp(`^(resume|pause) ${name}$`, "i") })
        .locator("xpath=ancestor::li[1]");
    const routine = (id) => api.get(`/routines/${id}`);
    const messages = () => page.getByRole("region", { name: "Messages" });
    const removeRoutine = (id) => async () => {
      const res = await page.request.delete(`/api/v1/routines/${id}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete routine ${res.status()}`);
    };

    // Every delivered run pushes to the owner's phone when Pushover is configured.
    await step("guard: Pushover is not configured on this instance", async () => {
      expect((await api.get("/notifications/status")).state).toBe("not_configured");
    });
    await step("setup: a faux bot to own the routines (API)", async () => {
      const models = await api.get("/models");
      botId = (await api.post("/bots", { name: botName, modelId: models.defaultModelId })).id;
      cleanup(() => api.delete(`/bots/${botId}`));
    });
    await step("the instance fires routines from one every-minute routines-tick job", async () => {
      const schedules = await api.get("/jobs/schedule");
      expect(schedules.find((s) => s.name === "routines-tick")).toMatchObject({
        cron: "* * * * *",
      });
    });

    await step("open the Scheduled tab on Home through the old /routines link", async () => {
      await page.goto("/routines");
      await expect(page).toHaveURL(/\/tasks\?tab=scheduled$/);
      await expect(page.getByRole("tab", { name: /^Scheduled/, selected: true })).toBeVisible();
    });

    await step("editor: a once routine 1-2 minutes ahead, in the viewer's zone", async () => {
      await page
        .getByRole("button", { name: /new schedule/i })
        .first()
        .click();
      const dialog = page.getByRole("dialog", { name: "New schedule" });
      await dialog.getByRole("combobox", { name: "Bot" }).click();
      await page.getByRole("option", { name: botName }).click();
      await dialog.getByLabel("Prompt").fill(prompt);
      await dialog.getByLabel(/^Name/).fill(onceName);
      await expect(dialog.getByLabel("Time zone")).toHaveValue(VIEWER_ZONE);
      await dialog.getByRole("tab", { name: "Once" }).click();
      await expect(dialog.getByText(`Read as a wall time in ${VIEWER_ZONE}.`)).toBeVisible();
      // The input has minute resolution: the next-but-one minute boundary is 60-120 s away,
      // far enough to save before it passes, near enough to wait for.
      fireAt = Math.floor((Date.now() + 120_000) / 60_000) * 60_000;
      await dialog.getByLabel("Run at").fill(wallInput(fireAt, VIEWER_ZONE));
      const hhmm = wallInput(fireAt, VIEWER_ZONE).slice(11);
      // New York is EST in winter, EDT in summer.
      await expect(dialog.getByText(new RegExp(`^Once, .*${hhmm} E[SD]T$`))).toBeVisible();
      await expect(dialog.getByRole("listitem")).toHaveCount(1); // a once slot previews one time
    });
    await proof("once-editor");

    await step("Create (enabled): the slot is the routine's next run, nothing else", async () => {
      await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
      await expect(page.getByText("Schedule created")).toBeVisible();
      await expect(page.getByRole("dialog")).not.toBeVisible();
      onceId = (await api.get("/routines")).find((r) => r.name === onceName)?.id;
      expect(onceId, "routine row in GET /routines").toBeTruthy();
      cleanup(removeRoutine(onceId));
      const row = await routine(onceId);
      expect(row).toMatchObject({
        enabled: true,
        action: "ask",
        tz: VIEWER_ZONE,
        timeZone: VIEWER_ZONE,
        schedule: { kind: "once", at: new Date(fireAt).toISOString() },
      });
      expect(new Date(row.nextRunAt).getTime()).toBe(fireAt);
      expect(await api.get(`/routines/${onceId}/runs`)).toEqual({ runs: [] });
      await expect(card(onceName)).toContainText(`Next run`);
      await expect(card(onceName)).toContainText(
        new RegExp(`${wallInput(fireAt, VIEWER_ZONE).slice(11)} E[SD]T`),
      );
      await expect(card(onceName).getByRole("switch")).toBeChecked();
    });
    await proof("once-armed");

    // While the once slot is pending: edit / pause / resume / delete a second routine.
    await step("setup: a second routine, enabled every hour (API)", async () => {
      const made = await api.post("/routines", {
        botId,
        name: editName,
        prompt: "before the edit",
        schedule: { kind: "interval", minutes: 60 },
        enabled: true,
      });
      editId = made.id;
      cleanup(removeRoutine(editId));
      await page.reload();
      await expect(card(editName)).toContainText(`${botName} · Every hour`);
    });

    await step("Edit: name, prompt, Daily 07:45 in Asia/Kolkata; Save sends a PATCH", async () => {
      await card(editName)
        .getByRole("button", { name: `Edit ${editName}` })
        .click();
      const dialog = page.getByRole("dialog", { name: "Edit schedule" });
      await expect(dialog.getByLabel("Prompt")).toHaveValue("before the edit");
      await expect(dialog.getByRole("tab", { name: "Interval" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(dialog.getByLabel("Interval minutes")).toHaveValue("60");
      await dialog.getByLabel(/^Name/).fill(edited);
      await dialog.getByLabel("Prompt").fill(editedPrompt);
      await dialog.getByLabel("Time zone").fill("Asia/Kolkata");
      await dialog.getByRole("tab", { name: "Daily" }).click();
      await dialog.getByRole("combobox", { name: "Time" }).click();
      await page.getByRole("option", { name: "07:45", exact: true }).click();
      await expect(dialog.getByText("Every day at 07:45 IST", { exact: true })).toBeVisible();
      await expect(dialog.getByText(/^\w{3}, .*07:45 IST$/)).toHaveCount(3);
      await proof("edit-dialog");
      const patch = page.waitForRequest(
        (r) => r.method() === "PATCH" && r.url().endsWith(`/api/v1/routines/${editId}`),
      );
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      const body = (await patch).postDataJSON();
      expect(body).toMatchObject({
        botId,
        name: edited,
        prompt: editedPrompt,
        tz: "Asia/Kolkata",
        schedule: { kind: "cron", expr: "45 7 * * *" },
      });
      await expect(page.getByText("Schedule saved")).toBeVisible();
      await expect(dialog).not.toBeVisible();
    });

    await step("reload: the edit persists on the card, in the editor and in the API", async () => {
      await page.reload();
      await expect(card(edited)).toContainText(`${botName} · Every day at 07:45 IST`);
      await expect(card(edited)).toContainText(/Next run .*07:45 IST/);
      await expect(card(editName)).toHaveCount(0);
      const row = await routine(editId);
      expect(row).toMatchObject({
        name: edited,
        prompt: editedPrompt,
        tz: "Asia/Kolkata",
        schedule: { kind: "cron", expr: "45 7 * * *" },
        enabled: true,
      });
      expect(new Date(row.nextRunAt).toISOString()).toMatch(/T02:15:00\.000Z$/); // 07:45 IST
      await card(edited)
        .getByRole("button", { name: `Edit ${edited}` })
        .click();
      const dialog = page.getByRole("dialog", { name: "Edit schedule" });
      await expect(dialog.getByLabel(/^Name/)).toHaveValue(edited);
      await expect(dialog.getByLabel("Prompt")).toHaveValue(editedPrompt);
      await expect(dialog.getByLabel("Time zone")).toHaveValue("Asia/Kolkata");
      await expect(dialog.getByRole("tab", { name: "Daily" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(dialog.getByRole("combobox", { name: "Time" })).toContainText("07:45");
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).not.toBeVisible();
    });
    await proof("edited");

    await step("card switch pauses it: Paused, no next run", async () => {
      const patch = page.waitForRequest(
        (r) => r.method() === "PATCH" && r.url().endsWith(`/api/v1/routines/${editId}`),
      );
      await card(edited)
        .getByRole("switch", { name: `Pause ${edited}` })
        .click();
      // The switch sends PATCH { enabled: false } (not POST /pause).
      expect((await patch).postDataJSON()).toEqual({ enabled: false });
      await expect(
        card(edited).getByRole("switch", { name: `Resume ${edited}` }),
      ).not.toBeChecked();
      await expect(card(edited).getByText("Paused", { exact: true })).toBeVisible();
      await expect.poll(async () => (await routine(editId)).enabled).toBe(false);
      expect((await routine(editId)).nextRunAt).toBeNull();
      await page.reload();
      await expect(card(edited).getByText("Paused", { exact: true })).toBeVisible();
    });
    await proof("paused");

    await step("card switch resumes it: the next 07:45 IST is back", async () => {
      await card(edited)
        .getByRole("switch", { name: `Resume ${edited}` })
        .click();
      await expect(card(edited).getByRole("switch", { name: `Pause ${edited}` })).toBeChecked();
      await expect(card(edited)).toContainText(/Next run .*07:45 IST/);
      await expect.poll(async () => (await routine(editId)).enabled).toBe(true);
      expect(new Date((await routine(editId)).nextRunAt).toISOString()).toMatch(/T02:15:00\.000Z$/);
    });

    // The page only calls POST /pause and /resume through "Resume" on a routine the app
    // auto-paused; prove the endpoints and that the card reflects them.
    await step("api-only: POST /pause and POST /resume, read back on the card", async () => {
      const paused = await api.post(`/routines/${editId}/pause`);
      expect(paused).toMatchObject({ enabled: false, nextRunAt: null });
      await page.reload();
      await expect(card(edited).getByText("Paused", { exact: true })).toBeVisible();
      const resumed = await api.post(`/routines/${editId}/resume`);
      expect(resumed.enabled).toBe(true);
      expect(new Date(resumed.nextRunAt).toISOString()).toMatch(/T02:15:00\.000Z$/);
      await page.reload();
      await expect(card(edited).getByRole("switch", { name: `Pause ${edited}` })).toBeChecked();
    });

    await step("Delete asks first and removes the routine", async () => {
      await card(edited)
        .getByRole("button", { name: `Actions for ${edited}` })
        .click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const confirm = page.getByRole("alertdialog", { name: `Delete "${edited}"?` });
      await expect(confirm).toContainText("permanently deleted");
      await confirm.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText("Schedule deleted")).toBeVisible();
      await expect(card(edited)).toHaveCount(0);
      const res = await page.request.get(`/api/v1/routines/${editId}`);
      expect(res.status()).toBe(404);
    });
    await proof("deleted");

    // Wait for the once slot to fire by itself. Budget: up to 120 s until the slot, the next
    // minute's tick and the queue's poll, then the faux reply streaming at 6 tokens/s, plus margin.
    await step("the bot's chat receives the scheduled run's message by itself", async () => {
      await page.goto(`/chats/${botId}`);
      const title = messages()
        .getByRole("paragraph")
        .filter({
          hasText: new RegExp(`^${onceName}$`),
        });
      await expect(page.getByPlaceholder(new RegExp(`message ${botName}`, "i"))).toBeVisible();
      // Opened before the slot: the message must arrive over the chat stream, not on load.
      if (Date.now() < fireAt - 5_000) await expect(title).toHaveCount(0);
      const budget = Math.max(0, fireAt - Date.now()) + 150_000;
      await expect(title).toBeVisible({ timeout: budget });
      const reply = messages().getByText(/^Echo: \[Routine "/);
      await expect(reply).toBeVisible({ timeout: 30_000 });
      await expect(reply).toContainText(`(${VIEWER_ZONE})`);
      await expect(reply).toContainText(prompt);
      await expect(reply).not.toContainText("started it by hand");
      // A delivered run is the message itself: no run card in the chat.
      await expect(page.getByTestId("routine-runs")).toHaveCount(0);
    });
    await proof("chat-message-live");

    await step("API: one run, trigger schedule, for the slot, delivered", async () => {
      await expect
        .poll(
          async () =>
            (await api.get(`/routines/${onceId}/runs`)).runs.map((r) => `${r.trigger}:${r.status}`),
          { timeout: 60_000 },
        )
        .toEqual(["schedule:delivered"]);
      const [run] = (await api.get(`/routines/${onceId}/runs`)).runs;
      expect(new Date(run.scheduledFor).getTime()).toBe(fireAt);
      expect(run.output).toMatch(/^Echo: /);
      expect(run.output).toContain(prompt);
      // A fired once routine is done: disabled, nothing next.
      const row = await routine(onceId);
      expect(row).toMatchObject({ enabled: false, done: true, nextRunAt: null, runCount: 1 });
    });

    await step("after a reload the message is still in the chat", async () => {
      await page.reload();
      await expect(
        messages()
          .getByRole("paragraph")
          .filter({ hasText: new RegExp(`^${onceName}$`) }),
      ).toBeVisible({ timeout: 30_000 });
      await expect(messages().getByText(/^Echo: \[Routine "/)).toContainText(prompt);
      await expect(messages().getByText(`**${onceName}**`)).toHaveCount(0);
      await expect(page.getByTestId("routine-runs")).toHaveCount(0);
    });
    await proof("chat-message");

    await step(
      "Recent runs lists it as `schedule` + sent you a message; the card says Done",
      async () => {
        await page.goto("/tasks?tab=scheduled");
        const run = page.getByRole("listitem").filter({ hasText: onceName }).filter({
          hasText: "sent you a message",
        });
        await expect(run).toBeVisible();
        await expect(run).toContainText("schedule");
        await expect(run).not.toContainText("manual");
        await expect(run).toContainText(prompt);
        await expect(card(onceName)).toContainText("Done · edit to pick a new time");
        await expect(
          card(onceName).getByRole("switch", { name: `Resume ${onceName}` }),
        ).toBeDisabled();
      },
    );
    await proof("recent-runs");
  },
  { contextOptions: { timezoneId: VIEWER_ZONE } },
);
