import { describe, expect, it } from "vite-plus/test";
import {
  chatPath,
  isWaitFocus,
  taskPath,
  waitFocus,
  workPath,
} from "../../../apps/web/src/shared/app-links";

describe("in-app links", () => {
  it("point at a task's page or a bot's chat", () => {
    expect(taskPath("t 1")).toBe("/tasks/t%201");
    expect(chatPath("chief")).toBe("/chats/chief");
  });

  it("carry the wait to focus in the chat", () => {
    expect(chatPath("chief", waitFocus("approval", 17))).toBe("/chats/chief?focus=approval%3A17");
  });

  it("open the task page for work in a task, and the chat otherwise", () => {
    expect(workPath({ taskId: "t1", botId: "chief" }, "approval:4")).toBe("/tasks/t1");
    expect(workPath({ taskId: null, botId: "chief" }, "approval:4")).toBe(
      "/chats/chief?focus=approval%3A4",
    );
    expect(workPath({ botId: "chief" })).toBe("/chats/chief");
  });
});

describe("the wait a link focuses", () => {
  it.each(["approval:4", "question:12", "takeover:1", "credentials:7"])("reads %s", (focus) => {
    expect(isWaitFocus(focus)).toBe(true);
  });

  it.each(["approval", "approval:", "approval:x", "message:4", "approval:4:5", " approval:4"])(
    "refuses %s",
    (focus) => {
      expect(isWaitFocus(focus)).toBe(false);
    },
  );

  it("is written the way it is read", () => {
    expect(waitFocus("credentials", 7)).toBe("credentials:7");
    expect(isWaitFocus(waitFocus("takeover", 3))).toBe(true);
  });
});
