// Feature: tasks (features/tasks.md). Home's own to-dos: add one from the box, edit it on
// its page, complete it, reopen it from Done, delete it with Undo on the toast.
import { journey, expect } from "../scripts/lib.mjs";

await journey("tasks", async ({ page, step, proof, cleanup, api, stamp }) => {
  const title = `Verify task ${stamp}`;
  const row = () => page.getByRole("link", { name: new RegExp(`^${title}\\b`) });
  const find = async () => (await api.get("/tasks")).find((t) => t.title === title);
  const tab = (name) =>
    page.getByRole("tablist", { name: "Task filters" }).getByRole("tab", { name });

  await step("open Home", async () => {
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible();
    await expect(tab(/^Needs you/)).toHaveAttribute("aria-selected", "true");
  });
  await step("add it as my own to-do", async () => {
    await page.getByRole("textbox", { name: "What do you want done?" }).fill(title);
    await page.getByRole("button", { name: "Just a to-do", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: /^To do/ })
        .getByRole("link", { name: new RegExp(`^${title}\\b`) }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "What do you want done?" })).toHaveValue("");
    const task = await find();
    expect(task).toMatchObject({ status: "todo", state: "todo", bot: null });
    cleanup(async () => (await find()) && api.delete(`/tasks/${task.id}`));
  });
  await proof("added");
  await step("edit notes and the due date on its page", async () => {
    await row().click();
    await expect(page).toHaveURL(/\/tasks\/[^/?]+$/);
    await page.getByRole("textbox", { name: "Notes" }).fill(`notes ${stamp}`);
    await page.getByRole("textbox", { name: "Notes" }).press("Control+Enter");
    await expect.poll(async () => (await find())?.description).toBe(`notes ${stamp}`);
    await page.getByRole("button", { name: "Add a due date" }).click();
    await page.getByRole("textbox", { name: "Due" }).fill("tomorrow 5pm");
    await page.getByRole("textbox", { name: "Due" }).press("Enter");
    await expect(page.getByRole("button", { name: /^Due Tomorrow, 5:00/ })).toBeVisible();
    await expect.poll(async () => (await find())?.dueAt).not.toBeNull();
    await page.getByRole("button", { name: "Back to Home" }).click();
    await expect(tab(/^Needs you/)).toHaveAttribute("aria-selected", "true");
  });
  await step("complete it: leaves Needs you, shows on Done", async () => {
    await page.getByRole("button", { name: `Complete "${title}"` }).click();
    await expect(page.getByRole("button", { name: `Complete "${title}"` })).toHaveCount(0);
    await tab(/^Done/).click();
    await expect(page.getByRole("button", { name: `Mark "${title}" as not done` })).toBeVisible();
    expect((await find())?.status).toBe("done");
  });
  await proof("completed");
  await step("reopen it from Done", async () => {
    await page.getByRole("button", { name: `Mark "${title}" as not done` }).click();
    await expect.poll(async () => (await find())?.status).toBe("todo");
    await expect(page.getByRole("button", { name: `Mark "${title}" as not done` })).toHaveCount(0);
  });
  await step("delete from its page: gone at once, Undo on the toast", async () => {
    await tab(/^Needs you/).click();
    await row().click();
    await page.getByRole("button", { name: "More task actions" }).click();
    await page.getByRole("menuitem", { name: "Delete task" }).click();
    const toast = page.getByRole("listitem").filter({ hasText: /^Deleted/ });
    await expect(toast.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(row()).toHaveCount(0);
    await expect.poll(find, { timeout: 15_000 }).toBeUndefined();
  });
  await proof("deleted");
});
