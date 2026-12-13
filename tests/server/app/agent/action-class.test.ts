import { describe, expect, it } from "vite-plus/test";
import { createTasksToolkit } from "../../../../packages/agent/src/toolkits/tasks";
import { actionClassOf, withinTrust } from "../../../../packages/agent/src/capabilities";

describe("action classes", () => {
  it("sorts the task tools by how hard they are to undo", () => {
    const classes = Object.fromEntries(
      createTasksToolkit({} as never).tools.map((tool) => [tool.name, actionClassOf(tool)]),
    );

    expect(classes).toEqual({
      create_task: "prepare",
      list_tasks: "look",
      update_task: "prepare",
      complete_task: "prepare",
      delete_task: "always",
    });
  });

  it("counts a vault tool as always asking, and anything unmarked as a commit", () => {
    expect(actionClassOf({ vault: true, readOnly: true })).toBe("always");
    expect(actionClassOf({})).toBe("commit");
  });

  it("lets a ceiling cover the classes up to it, never the ones that always ask", () => {
    expect(withinTrust("look", "prepare")).toBe(true);
    expect(withinTrust("prepare", "prepare")).toBe(true);
    expect(withinTrust("commit", "prepare")).toBe(false);
    expect(withinTrust("commit", "commit")).toBe(true);
    expect(withinTrust("always", "commit")).toBe(false);
  });
});
