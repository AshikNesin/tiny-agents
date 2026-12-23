import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Toaster } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DELETE_HOLD_MS, dropHeldDeletes, isHeld, undoableDelete } from "@/lib/held-delete";
import { tasksApi } from "../../../apps/web/src/core-plugins/tasks/web/tasks-api";
import { ApiFailure, fakeApi } from "../fakes/api";

let api: ReturnType<typeof fakeApi>;
let shown: string[] = [];
let refreshes = 0;

function remove(id: string, key = `task:${id}`) {
  undoableDelete({
    key,
    title: "Deleted",
    description: `Task ${id}`,
    hide: () => {
      shown = shown.filter((row) => row !== id);
    },
    remove: (options) => tasksApi.remove({ params: { id }, ...options }),
    failed: "Failed to delete the task",
    refresh: () => {
      refreshes += 1;
    },
  });
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe("undoableDelete", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    api = fakeApi();
    api.delete("/tasks/:id", () => undefined);
    shown = ["t1", "t2"];
    refreshes = 0;
    render(<Toaster />);
  });

  it("drops every held delete without sending it, so none outlives its test", async () => {
    act(() => remove("t1"));
    expect(isHeld("task:t1")).toBe(true);

    dropHeldDeletes();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELETE_HOLD_MS);
    });

    expect(isHeld("task:t1")).toBe(false);
    expect(api.sent("DELETE", "/tasks/t1")).toEqual([]);
  });

  it("hides the row at once and sends the delete only once the hold ends", async () => {
    act(() => remove("t1"));

    expect(shown).toEqual(["t2"]);
    await flush();
    expect(screen.getByText("Task t1")).toBeInTheDocument();
    expect(api.sent("DELETE", "/tasks/t1")).toEqual([]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELETE_HOLD_MS);
    });

    expect(api.sent("DELETE", "/tasks/t1").map((request) => request.keepalive)).toEqual([false]);
    expect(refreshes).toBe(1);
  });

  it("Undo cancels the delete and refreshes the list", async () => {
    act(() => remove("t1"));

    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELETE_HOLD_MS * 2);
    });

    expect(api.sent("DELETE", "/tasks/t1")).toEqual([]);
    expect(refreshes).toBe(1);
  });

  it("sends the delete at once with keepalive when the page closes", async () => {
    act(() => remove("t2"));

    window.dispatchEvent(new Event("pagehide"));
    await flush();

    expect(api.sent("DELETE", "/tasks/t2").map((request) => request.keepalive)).toEqual([true]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELETE_HOLD_MS);
    });
    expect(api.sent("DELETE", "/tasks/t2")).toHaveLength(1);
  });

  it("says why when the server refuses, and refreshes so the row comes back", async () => {
    api.delete("/tasks/:id", () => {
      throw new ApiFailure(409, "Task is running");
    });
    act(() => remove("t1"));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(DELETE_HOLD_MS);
    });

    await vi.waitFor(async () => {
      await flush();
      expect(screen.getByText("Task is running")).toBeInTheDocument();
    });
    expect(refreshes).toBe(1);
  });
});
