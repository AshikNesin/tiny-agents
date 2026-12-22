import { describe, expect, it } from "vite-plus/test";
import { notifyEach } from "../../../packages/std/src/index";

describe("notifyEach", () => {
  it("calls every listener with the arguments, in the order they were added", () => {
    const heard: string[] = [];
    const listeners = new Set<(id: string, count: number) => void>([
      (id, count) => heard.push(`first ${id} ${count}`),
      (id, count) => heard.push(`second ${id} ${count}`),
    ]);
    notifyEach(listeners, () => heard.push("threw"), "chat-7", 2);
    expect(heard).toEqual(["first chat-7 2", "second chat-7 2"]);
  });

  it("reports a listener that throws and still calls the rest", () => {
    const heard: string[] = [];
    const failures: unknown[] = [];
    const boom = new Error("boom");
    const listeners = [
      () => {
        throw boom;
      },
      () => heard.push("after"),
    ];
    notifyEach(listeners, (error) => failures.push(error));
    expect(heard).toEqual(["after"]);
    expect(failures).toEqual([boom]);
  });

  it("calls the listeners that were there when it started, not one added meanwhile", () => {
    const heard: string[] = [];
    const listeners = new Set<() => void>();
    listeners.add(() => {
      heard.push("first");
      listeners.add(() => heard.push("late"));
    });
    notifyEach(listeners, () => undefined);
    expect(heard).toEqual(["first"]);
    expect(listeners.size).toBe(2);
  });
});
