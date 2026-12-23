import { describe, expect, it } from "vite-plus/test";
import {
  parseDue,
  parseQuickTask,
} from "../../../apps/web/src/core-plugins/tasks/web/task-quick-add";

const now = new Date(2026, 9, 30, 10, 0);

describe("parseQuickTask", () => {
  it("reads a day, a time and a priority, and keeps the rest as the title", () => {
    const parsed = parseQuickTask("Call mom tomorrow 5pm !high", now);
    expect(parsed.title).toBe("Call mom");
    expect(parsed.priority).toBe("high");
    expect(parsed.due).toEqual(new Date(2026, 9, 31, 17, 0));
  });

  it("reads weekdays as the next such day, and 'at' times", () => {
    expect(parseQuickTask("Standup fri at 9:30am", now).due).toEqual(new Date(2026, 10, 6, 9, 30));
    expect(parseQuickTask("Gym monday", now).due).toEqual(new Date(2026, 10, 2, 23, 59));
  });

  it("moves a time that already passed today to tomorrow", () => {
    expect(parseQuickTask("Water plants 8am", now).due).toEqual(new Date(2026, 9, 31, 8, 0));
  });

  it("leaves plain titles and bare numbers alone", () => {
    expect(parseQuickTask("Buy 2 milk", now)).toEqual({ title: "Buy 2 milk" });
    expect(parseQuickTask("Read chapter 12 !low", now)).toEqual({
      title: "Read chapter 12",
      priority: "low",
    });
  });

  it("keeps the words when nothing but shorthand was typed", () => {
    expect(parseQuickTask("tomorrow", now)).toEqual({ title: "tomorrow" });
  });

  it("parses comma-separated date, time, and natural-language priority cleanly", () => {
    expect(
      parseQuickTask("E2E parser test: reply nothing, tomorrow at 5pm, high priority", now),
    ).toEqual({
      title: "E2E parser test: reply nothing",
      due: new Date(2026, 9, 31, 17, 0),
      priority: "high",
    });

    expect(parseQuickTask("Call the bank friday 9am, low priority", now)).toEqual({
      title: "Call the bank",
      due: new Date(2026, 10, 6, 9, 0),
      priority: "low",
    });

    expect(parseQuickTask("Review doc, medium priority", now)).toEqual({
      title: "Review doc",
      priority: "medium",
    });
  });

  it("handles urgent priority and leaves plain tasks untouched", () => {
    expect(parseQuickTask("Buy milk urgent tomorrow 8am", now)).toEqual({
      title: "Buy milk",
      due: new Date(2026, 9, 31, 8, 0),
      priority: "high",
    });

    expect(parseQuickTask("Take out the trash", now)).toEqual({
      title: "Take out the trash",
    });
  });

  it("supports common time and date phrasings", () => {
    expect(parseQuickTask("Ship release tomorrow at 5 pm", now)).toEqual({
      title: "Ship release",
      due: new Date(2026, 9, 31, 17, 0),
    });

    expect(parseQuickTask("Ship release at 5pm tomorrow", now)).toEqual({
      title: "Ship release",
      due: new Date(2026, 9, 31, 17, 0),
    });

    expect(parseQuickTask("Dentist next friday 9am", now)).toEqual({
      title: "Dentist",
      due: new Date(2026, 10, 6, 9, 0),
    });

    expect(parseQuickTask("Check oven in 2 hours", now)).toEqual({
      title: "Check oven",
      due: new Date(2026, 9, 30, 12, 0),
    });

    expect(parseQuickTask("Walk dog today 6pm", now)).toEqual({
      title: "Walk dog",
      due: new Date(2026, 9, 30, 18, 0),
    });

    expect(parseQuickTask("Holiday prep dec 20 at noon", now)).toEqual({
      title: "Holiday prep",
      due: new Date(2026, 11, 20, 12, 0),
    });
  });

  it("rolls past month/day dates to next year and tidies leading separators", () => {
    expect(parseQuickTask("Renew passport jan 5 at 9am", now)).toEqual({
      title: "Renew passport",
      due: new Date(2027, 0, 5, 9, 0),
    });

    expect(parseQuickTask("Tomorrow at 5pm, send invoice", now)).toEqual({
      title: "send invoice",
      due: new Date(2026, 9, 31, 17, 0),
    });
  });

  it("drops the word that only joined the title to the date", () => {
    expect(parseQuickTask("Book a table for four on Friday", now)).toEqual({
      title: "Book a table for four",
      due: new Date(2026, 10, 6, 23, 59),
    });
    expect(parseQuickTask("Send the deck due by tomorrow", now)).toEqual({
      title: "Send the deck",
      due: new Date(2026, 9, 31, 23, 59),
    });
    expect(parseQuickTask("Call on friday about rent", now)).toEqual({
      title: "Call about rent",
      due: new Date(2026, 10, 6, 23, 59),
    });
    expect(parseQuickTask("Shop for groceries", now)).toEqual({ title: "Shop for groceries" });
  });

  it("reads next week as next Monday", () => {
    expect(parseQuickTask("Plan the offsite next week", now)).toEqual({
      title: "Plan the offsite",
      due: new Date(2026, 10, 2, 23, 59),
    });
  });
});

describe("parseDue", () => {
  it("reads a due date typed on its own", () => {
    expect(parseDue("fri 5pm", now)).toEqual(new Date(2026, 10, 6, 17, 0));
    expect(parseDue("by tomorrow", now)).toEqual(new Date(2026, 9, 31, 23, 59));
    expect(parseDue("in 3 days", now)).toEqual(new Date(2026, 10, 2, 23, 59));
  });

  it("refuses words that are not only a date", () => {
    expect(parseDue("whenever", now)).toBeNull();
    expect(parseDue("lunch fri", now)).toBeNull();
    expect(parseDue("", now)).toBeNull();
  });
});
