// Feature: tasks (features/tasks.md). Home's own to-dos: add one from the box, edit it,
// complete it, reopen it from Done, delete it.
import { journey, expect } from "../scripts/lib.mjs";

await journey("tasks", async ({ page, step, proof, cleanup, api, stamp }) => {
  const title = `Verify task ${stamp}`;
  const row = () => page.getByRole("button", { name: new RegExp(`^${title}\\b`) });
  const find = async () => (await api.get("/tasks")).find((t) => t.title === title);
  const tab = (name) =>
    page.getByRole("tablist", { name: "Task filters" }).getByRole("tab", { name });

  await step("open Home", async () => {
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible();
    await expect(tab(/^Inbox/)).toHaveAttribute("aria-selected", "true");
  });
  await step("add it as my own to-do", async () => {
    await page.getByRole("textbox", { name: "What do you want done?" }).fill(title);
    await page.getByRole("button", { name: "Just a to-do", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: /^To do/ })
        .getByRole("button", { name: new RegExp(`^${title}\\b`) }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "What do you want done?" })).toHaveValue("");
    const task = await find();
    expect(task).toMatchObject({ status: "todo", state: "todo", bot: null });
    cleanup(async () => (await find()) && api.delete(`/tasks/${task.id}`));
  });
  await proof("added");
  await step("edit notes in the task dialog", async () => {
    await row().click();
    const dialog = page.getByRole("dialog", { name: "Edit task" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Notes").fill(`notes ${stamp}`);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Task saved")).toBeVisible();
    expect((await find())?.description).toBe(`notes ${stamp}`);
  });
  await step("complete it: leaves the Inbox, shows on Done", async () => {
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
  await step("delete through the confirm dialog", async () => {
    await tab(/^Inbox/).click();
    await row().click();
    await page
      .getByRole("dialog", { name: "Edit task" })
      .getByRole("button", { name: /delete/i })
      .click();
    await page
      .getByRole("alertdialog", { name: `Delete "${title}"?` })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(row()).toHaveCount(0);
    await expect.poll(find).toBeUndefined();
  });
  await proof("deleted");
});
