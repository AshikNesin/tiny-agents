// Feature: jobs-admin (features/jobs-admin.md). The /jobs operator tools jobs.mjs leaves out:
// Retry a cancelled job from its detail page (POST /jobs/:id/retry), select rows and bulk re-run
// them (POST /jobs/bulk-rerun), the Schedule dialog → Scheduled jobs panel → edit → cancel
// (POST/DELETE /jobs/schedule…), and Purge by state (DELETE /jobs/state/cancelled) on a state that
// holds only this drive's jobs, proving every other job survives. No job type this app registers
// fails on demand, so the jobs here are real `routines-tick` jobs that are cancelled or complete.
import { journey, expect } from "../scripts/lib.mjs";

// 03:00 on 1 January (then 04:00 after the edit): cannot fire during a drive in November.
const CRON = "0 3 1 1 *";
const CRON_EDITED = "0 4 1 1 *";
// The routines plugin's one-minute tick: running it early only fires routines already due.
const TICK = "routines-tick";

await journey("jobs-admin", async ({ page, step, proof, cleanup, api, stamp }) => {
  const schedName = "memory-tidy";
  const short = (id) => id.slice(0, 6);
  const label = (id) => `${TICK} (${short(id)})`;
  const jobRow = (id) => page.getByRole("row", { name: `Job ${label(id)}` });
  const job = (id) => api.get(`/jobs/${id}`);
  const editButton = () => page.getByRole("button", { name: `Edit schedule ${schedName}` });
  const cancelButton = () => page.getByRole("button", { name: `Cancel schedule ${schedName}` });
  const ours = async () =>
    (await api.get("/jobs?limit=500")).jobs.filter((j) => j.data?.verify === stamp);
  const scheduleOf = async () =>
    (await api.get("/jobs/schedule")).find((s) => s.name === schedName);
  const responseTo = (method, pathRe) =>
    page.waitForResponse((r) => r.request().method() === method && pathRe.test(r.url()));
  let jobA;
  let jobB;
  let jobC;
  let parked;
  let original;
  let copies = [];
  let othersBeforePurge = [];

  // Runs last: every job this drive made, and the app's own schedule put back.
  cleanup(async () => {
    for (const j of await ours()) {
      const res = await page.request.delete(`/api/v1/jobs/${j.id}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete job ${j.id}: ${res.status()}`);
    }
    if (original) {
      const { cron, data, timezone } = original;
      await api.post("/jobs/schedule", { jobName: schedName, cron, data, options: { timezone } });
      expect(await scheduleOf()).toMatchObject({ cron, timezone });
    }
    expect(await ours()).toHaveLength(0);
  });

  await step(
    `setup: three ${TICK} jobs queued an hour ahead and cancelled, one parked job of the scheduled type (API)`,
    async () => {
      const queue = async (n) =>
        (
          await api.post("/jobs", {
            jobName: TICK,
            data: { verify: stamp, n },
            options: { delaySeconds: 3600 },
          })
        ).jobId;
      jobA = await queue(1);
      jobB = await queue(2);
      jobC = await queue(3);
      for (const id of [jobA, jobB, jobC]) {
        await api.post(`/jobs/${id}/cancel`);
        expect((await job(id)).state).toBe("cancelled");
      }
      // Only a registered type can be queued or scheduled, so the drive borrows this app's own
      // daily schedule; the cleanup puts it back.
      original = await scheduleOf();
      parked = (
        await api.post("/jobs", {
          jobName: schedName,
          data: { verify: stamp },
          options: { delaySeconds: 3600 },
        })
      ).jobId;
      expect((await job(parked)).state).toBe("created");
    },
  );

  await step("Cancelled tab: open a cancelled job from its row (/jobs/:jobId)", async () => {
    await page.goto("/jobs?state=cancelled");
    await expect(page.getByRole("heading", { name: "Cancelled jobs" })).toBeVisible();
    await page.getByRole("link", { name: `View details for job ${label(jobA)}` }).click();
    await expect(page).toHaveURL(new RegExp(`/jobs/${jobA}$`));
    await expect(page.getByRole("heading", { name: TICK, level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  });
  await proof("cancelled-detail");

  await step("Retry: the job is queued again, runs now and completes", async () => {
    expect((await job(jobA)).startedAt).toBeNull();
    const retried = responseTo("POST", new RegExp(`/api/v1/jobs/${jobA}/retry$`));
    await page.getByRole("button", { name: "Retry" }).click();
    expect((await retried).status()).toBe(200);
    await expect(page.getByText("Job has been queued for retry")).toBeVisible();
    await expect.poll(async () => (await job(jobA)).state, { timeout: 30_000 }).toBe("completed");
    expect((await job(jobA)).startedAt).not.toBeNull();
    await page.reload();
    await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Re-run" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  });
  await proof("retried");

  await step("setup: job B retried too (API), so two rows can be re-run", async () => {
    await api.post(`/jobs/${jobB}/retry`);
    await expect.poll(async () => (await job(jobB)).state, { timeout: 30_000 }).toBe("completed");
  });

  await step("select both completed rows and Rerun 2 after confirming", async () => {
    await page.goto("/jobs?state=completed");
    await expect(jobRow(jobA)).toBeVisible();
    await page.getByRole("checkbox", { name: `Select job ${label(jobA)}` }).click();
    await page.getByRole("checkbox", { name: `Select job ${label(jobB)}` }).click();
    await expect(page.getByRole("checkbox", { name: `Select job ${label(jobA)}` })).toBeChecked();
    await page.getByRole("button", { name: "Rerun 2" }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText("Re-run 2 selected jobs?");
    await proof("bulk-rerun-confirm");
    const bulk = responseTo("POST", /\/api\/v1\/jobs\/bulk-rerun$/);
    await confirm.getByRole("button", { name: "Re-run" }).click();
    const results = (await (await bulk).json()).data;
    expect(results.map((r) => [r.jobId, r.success]).sort()).toEqual(
      [
        [jobA, true],
        [jobB, true],
      ].sort(),
    );
    await expect(page.getByText("Successfully triggered re-run for 2 of 2 jobs.")).toBeVisible();
    copies = results.map((r) => r.newJobId);
    // The selection clears once the re-run went through.
    await expect(page.getByRole("button", { name: /^Rerun \d/ })).toHaveCount(0);
  });

  await step("the copies carry the same payloads and run too; the originals stay", async () => {
    for (const id of copies)
      await expect.poll(async () => (await job(id)).state, { timeout: 30_000 }).toBe("completed");
    const data = await Promise.all(copies.map(async (id) => (await job(id)).data.n));
    expect(data.sort()).toEqual([1, 2]);
    expect((await job(jobA)).state).toBe("completed");
    expect((await job(jobB)).state).toBe("completed");
    await page.reload();
    for (const id of [jobA, jobB, ...copies]) await expect(jobRow(id)).toBeVisible();
  });
  await proof("bulk-rerun-done");

  await step("Schedule: replace the recurring job through the dialog", async () => {
    await page.goto("/jobs");
    await page.getByRole("button", { name: "Schedule", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Schedule recurring job" });
    await expect(dialog).toBeVisible();
    // Payload first: the job-type menu's focus return can swallow the editor click (jobs.mjs).
    await dialog.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText(`{"verify": "${stamp}"}`);
    await dialog.getByLabel("Cron expression").fill(CRON);
    await dialog.getByRole("button", { name: "Job type" }).click();
    await page.getByRole("menuitem", { name: schedName }).click();
    await expect(dialog.getByRole("button", { name: "Job type" })).toHaveText(schedName);
    const scheduled = responseTo("POST", /\/api\/v1\/jobs\/schedule$/);
    await dialog.getByRole("button", { name: "Schedule job" }).click();
    expect((await scheduled).status()).toBe(201);
    await expect(page.getByText("Job has been scheduled")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    const row = (await api.get("/jobs/schedule")).find((s) => s.name === schedName);
    expect(row).toMatchObject({ cron: CRON, data: { verify: stamp } });
  });

  await step("the Scheduled jobs panel lists it, also after a reload", async () => {
    await page.reload();
    // The panel renders a desktop grid and (hidden) phone cards: first() is the desktop row.
    // Its name text also labels the parked job's row, so the panel's own buttons identify it.
    await expect(page.getByRole("heading", { name: "Scheduled jobs" })).toBeVisible();
    await expect(editButton().first()).toBeAttached();
    await expect(page.getByText(CRON, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(`{"verify":"${stamp}"}`).first()).toBeVisible();
  });
  await proof("scheduled-panel");

  await step("Edit schedule: the cron changes, the name is fixed", async () => {
    await page.getByText(CRON, { exact: true }).first().hover(); // the buttons show on hover
    await editButton().first().click();
    const dialog = page.getByRole("dialog", { name: "Edit scheduled job" });
    await expect(dialog.getByRole("button", { name: "Job type" })).toBeDisabled();
    await expect(dialog.getByLabel("Cron expression")).toHaveValue(CRON);
    await dialog.getByLabel("Cron expression").fill(CRON_EDITED);
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Scheduled job has been updated")).toBeVisible();
    await expect(page.getByText(CRON_EDITED, { exact: true }).first()).toBeVisible();
    const rows = (await api.get("/jobs/schedule")).filter((s) => s.name === schedName);
    expect(rows.map((s) => s.cron)).toEqual([CRON_EDITED]);
  });

  await step("Cancel schedule after confirming: gone from the panel and the API", async () => {
    await page.getByText(CRON_EDITED, { exact: true }).first().hover();
    await cancelButton().first().click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText(`Cancel scheduled job "${schedName}"?`);
    const removed = responseTo("DELETE", new RegExp(`/api/v1/jobs/schedule/${schedName}$`));
    await confirm.getByRole("button", { name: "Cancel schedule" }).click();
    expect((await removed).status()).toBe(200);
    await expect(page.getByText("Scheduled job has been cancelled")).toBeVisible();
    await expect(cancelButton()).toHaveCount(0);
    await expect(page.getByText(CRON_EDITED, { exact: true })).toHaveCount(0);
    await expect
      .poll(async () => (await api.get("/jobs/schedule")).some((s) => s.name === schedName))
      .toBe(false);
    // Cancelling the schedule leaves already-queued jobs of that type alone.
    expect((await job(parked)).state).toBe("created");
  });
  await proof("schedule-cancelled");

  await step("guard: every Cancelled job on this run is one this drive created", async () => {
    const cancelled = (await api.get("/jobs?state=cancelled&limit=500")).jobs;
    const strangers = cancelled.filter((j) => j.data?.verify !== stamp).map((j) => j.id);
    expect(strangers, "Purge Cancelled would delete jobs this drive did not create").toEqual([]);
    expect(cancelled.map((j) => j.id)).toEqual([jobC]);
    othersBeforePurge = (await api.get("/jobs?limit=500")).jobs
      .filter((j) => j.state !== "cancelled")
      .map((j) => j.id);
    expect(othersBeforePurge).toContain(parked);
    expect(othersBeforePurge).toEqual(expect.arrayContaining([jobA, jobB, ...copies]));
  });

  await step(
    "Purge Cancelled after confirming: the cancelled job goes, every other job stays",
    async () => {
      await page.goto("/jobs?state=cancelled");
      await expect(jobRow(jobC)).toBeVisible();
      await page.getByRole("button", { name: "Purge Cancelled" }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toContainText("Purge all Cancelled jobs?");
      await proof("purge-confirm");
      const purged = responseTo("DELETE", /\/api\/v1\/jobs\/state\/cancelled$/);
      await confirm.getByRole("button", { name: "Purge" }).click();
      expect((await (await purged).json()).data.count).toBe(1);
      await expect(page.getByText("Purged 1 Cancelled jobs")).toBeVisible();
      await expect(page.getByText("No cancelled jobs")).toBeVisible();
      expect((await api.get("/jobs?state=cancelled&limit=500")).jobs).toHaveLength(0);
      expect((await page.request.get(`/api/v1/jobs/${jobC}`)).status()).toBe(404);
      const left = new Set((await api.get("/jobs?limit=500")).jobs.map((j) => j.id));
      expect(
        othersBeforePurge.filter((id) => !left.has(id)),
        "jobs lost to the purge",
      ).toEqual([]);
      expect((await job(parked)).state).toBe("created");
    },
  );
  await proof("purged");
});
