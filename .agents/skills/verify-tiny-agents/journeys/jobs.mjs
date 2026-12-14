// Feature: jobs (features/jobs.md). A real `routines-tick` job queued an hour ahead; the /jobs
// list, state filter, row link, detail page, Cancel/Resume (it then runs and completes), Add job
// with another real type (`memory-tidy`) → completed, Re-run of a completed job, Delete.
import { journey, expect } from "../scripts/lib.mjs";

// Both are real job types this app registers: the routines plugin's one-minute tick (it fires
// routines whose time has come, so running it early is harmless) and the memory plugin's daily
// tidy of each bot's memory pages (a verify instance has no model to tidy with, so it ends at once).
const TICK = "routines-tick";
const PRUNE = "memory-tidy";

await journey("jobs", async ({ page, step, proof, cleanup, api, stamp }) => {
  const short = (id) => id.slice(0, 6);
  const jobRow = (name, id) => page.getByRole("row", { name: `Job ${name} (${short(id)})` });
  const detailPath = (name, id) => `/jobs/${name}/${id}`; // the route App.tsx mounts
  const jobState = async (id) => (await api.get(`/jobs/${id}`)).state;
  const ours = async () =>
    (await api.get("/jobs?limit=500")).jobs.filter((j) => j.data?.verify === stamp);
  // A product bug fails the drive at the end but lets the rest of the recipe run.
  const bugs = [];
  const bugStep = async (name, body) => {
    try {
      await step(name, body);
    } catch {
      bugs.push(name);
      await proof(`bug-${bugs.length}`);
    }
  };
  let armedId;
  let doneId;
  let copyId;

  // Runs last: every job this drive queued carries its stamp.
  cleanup(async () => {
    for (const j of await ours()) {
      const res = await page.request.delete(`/api/v1/jobs/${j.id}`);
      if (!res.ok() && res.status() !== 404) throw new Error(`delete job ${j.id}: ${res.status()}`);
    }
  });

  await step(`setup: a ${TICK} job queued an hour ahead (API)`, async () => {
    const res = await api.post("/jobs", {
      jobName: TICK,
      data: { verify: stamp },
      options: { delaySeconds: 3600 },
    });
    armedId = res.jobId;
    expect(await jobState(armedId)).toBe("created");
  });
  await step("/jobs lists the armed job as Created", async () => {
    await page.goto("/jobs");
    await expect(page.getByRole("heading", { name: "Jobs", level: 1 })).toBeVisible();
    await expect(jobRow(TICK, armedId)).toBeVisible();
    await expect(jobRow(TICK, armedId).getByRole("cell").nth(1)).toHaveText("Created");
  });
  await proof("list");
  await step("the Created stat tile filters the list", async () => {
    await page.getByRole("button", { name: /^Created\b/ }).click();
    await expect(page).toHaveURL(/state=created/);
    await expect(page.getByRole("heading", { name: "Created jobs" })).toBeVisible();
    await expect(jobRow(TICK, armedId)).toBeVisible();
    await expect(page.getByRole("button", { name: /purge created/i })).toBeVisible();
  });
  await proof("filtered-created");
  await bugStep("clicking a job row opens its detail page", async () => {
    await page
      .getByRole("link", { name: `View details for job ${TICK} (${short(armedId)})` })
      .click();
    await expect(page.getByRole("heading", { name: TICK, level: 1 })).toBeVisible();
    await expect(page.getByText(armedId)).toBeVisible();
  });
  await step(
    "detail page (mounted route): state, overview, data, logs, allowed actions",
    async () => {
      await page.goto(detailPath(TICK, armedId));
      await expect(page.getByRole("heading", { name: TICK, level: 1 })).toBeVisible();
      await expect(page.getByText(armedId)).toBeVisible();
      await expect(page.getByText("Created", { exact: true }).first()).toBeVisible();
      await expect(page.getByText("Overview")).toBeVisible();
      await expect(page.getByText("Retries")).toBeVisible();
      await expect(page.locator("main")).toContainText(stamp);
      await expect(page.getByText("No logs available")).toBeVisible();
      await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
    },
  );
  await proof("detail-created");
  await step("Cancel moves it to Cancelled and offers Retry/Resume", async () => {
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("Job has been cancelled")).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    expect(await jobState(armedId)).toBe("cancelled");
  });
  await proof("detail-cancelled");
  await step("Resume re-queues it to run now; the page polls it to Completed", async () => {
    await page.getByRole("button", { name: "Resume" }).click();
    await expect(page.getByText("Job has been resumed")).toBeVisible();
    // Resume (like Retry) sets runAt to now, so the tick runs on the queue's next poll. Wait on
    // the job's state: the text "Completed" also labels an Overview field, so it matches before
    // the job has run.
    await expect.poll(() => jobState(armedId), { timeout: 30_000 }).toBe("completed");
    await expect(page.getByRole("button", { name: "Re-run" })).toBeVisible({ timeout: 15_000 });
  });
  await proof("detail-resumed-completed");
  await step(`Add job: a ${PRUNE} job runs and completes`, async () => {
    await page.goto("/jobs");
    await page.getByRole("button", { name: "Add job" }).click();
    const dialog = page.getByRole("dialog", { name: "Add new job" });
    // Payload first: the job-type menu's closing focus juggling can swallow the editor click.
    await dialog.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    // insertText, not type(): CodeMirror auto-closes quotes while typing.
    await page.keyboard.insertText(`{"verify": "${stamp}", "via": "add-job"}`);
    await expect(dialog.locator(".cm-content")).toContainText(stamp);
    await dialog.getByRole("button", { name: "Job type" }).click();
    await page.getByRole("menuitem", { name: PRUNE }).click();
    await expect(dialog.getByRole("button", { name: "Job type" })).toHaveText(PRUNE);
    await expect(dialog.locator(".cm-content")).toContainText(stamp);
    await dialog.getByRole("button", { name: "Add job" }).click();
    await expect(page.getByText("Job has been added to the queue.")).toBeVisible();
    doneId = (await ours()).find((j) => j.name === PRUNE && j.data?.via === "add-job")?.id;
    expect(doneId, "the dialog queued the job").toBeTruthy();
    await expect.poll(() => jobState(doneId), { timeout: 30_000 }).toBe("completed");
  });
  await bugStep("the toast's View job link opens the new job", async () => {
    await page.getByRole("link", { name: `View job (${short(doneId)})` }).click();
    await expect(page.getByRole("heading", { name: PRUNE, level: 1 })).toBeVisible();
    await expect(page.getByText(doneId)).toBeVisible();
  });
  await step("completed job detail: Completed, Re-run + Delete only", async () => {
    await page.goto(detailPath(PRUNE, doneId));
    await expect(page.getByText(doneId)).toBeVisible();
    await expect(page.getByText("Completed", { exact: true }).first()).toBeVisible();
    await expect(page.locator("main")).toContainText("add-job");
    await expect(page.getByRole("button", { name: "Re-run" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  });
  await proof("detail-completed");
  await step("Re-run queues a fresh copy that runs; the original stays completed", async () => {
    await page.getByRole("button", { name: "Re-run" }).click();
    await expect(page.getByText("Job re-run created.")).toBeVisible();
    const copy = (await ours()).find((j) => j.id !== doneId && j.data?.via === "add-job");
    expect(copy, "a new job with the same data").toBeTruthy();
    expect(copy.name).toBe(PRUNE);
    copyId = copy.id;
    await expect.poll(() => jobState(copyId), { timeout: 30_000 }).toBe("completed");
    expect(await jobState(doneId)).toBe("completed");
  });
  await proof("detail-rerun");
  await step(
    "the Completed tab lists the copy; Delete from the row menu after confirming",
    async () => {
      await page.goto("/jobs?state=completed");
      await expect(page.getByRole("heading", { name: "Completed jobs" })).toBeVisible();
      await expect(jobRow(PRUNE, copyId)).toBeVisible();
      await page
        .getByRole("button", { name: `Actions for job ${PRUNE} (${short(copyId)})` })
        .click();
      await page.getByRole("menuitem", { name: "Delete" }).click();
      const confirm = page.getByRole("alertdialog");
      await expect(confirm).toContainText(`Delete job ${PRUNE} (${short(copyId)})?`);
      await confirm.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText("Job has been deleted")).toBeVisible();
      await expect(jobRow(PRUNE, copyId)).toHaveCount(0);
      expect((await page.request.get(`/api/v1/jobs/${copyId}`)).status()).toBe(404);
    },
  );
  await step("Delete from the detail page returns to /jobs", async () => {
    await page.goto(detailPath(PRUNE, doneId));
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(page).toHaveURL(/\/jobs$/);
    expect((await page.request.get(`/api/v1/jobs/${doneId}`)).status()).toBe(404);
  });
  await step("an unknown job id shows Job not found", async () => {
    await page.goto(`/jobs/${TICK}/00000000-0000-4000-8000-000000000000`);
    await expect(page.getByText("Job not found", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to Jobs" })).toBeVisible();
  });
  await proof("not-found");
  if (bugs.length) throw new Error(`product bug(s): ${bugs.join("; ")}`);
});
