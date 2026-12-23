import { describe, expect, it } from "vite-plus/test";
import {
  atFromLocalInput,
  friendlySchedule,
  isValidCron,
  localInputFromAt,
  nextOccurrence,
  previewFireTimes,
} from "../../../apps/web/src/core-plugins/routines/schedule";
import { canonicalTimeZone } from "../../../apps/web/src/shared/time-zone";

const IST = "Asia/Kolkata";
const LONDON = "Europe/London";

describe("once inputs (wall time in the routine's zone)", () => {
  it("reads a datetime-local value in the given zone", () => {
    expect(atFromLocalInput("2026-11-01T09:00", IST)).toBe("2026-11-01T03:30:00.000Z");
    expect(atFromLocalInput("2026-07-01T09:00", LONDON)).toBe("2026-07-01T08:00:00.000Z");
    expect(atFromLocalInput("2026-12-01T09:00", LONDON)).toBe("2026-12-01T09:00:00.000Z");
  });

  it("reads a bare clock time as the next such time in the zone", () => {
    const now = new Date("2026-10-20T10:00:00Z");
    expect(atFromLocalInput("09:00", IST, now)).toBe("2026-10-21T03:30:00.000Z");
    expect(atFromLocalInput("18:00", IST, now)).toBe("2026-10-20T12:30:00.000Z");
  });

  it("refuses a time without a zone it cannot place", () => {
    expect(() => atFromLocalInput("tomorrow", IST)).toThrow(/is not a time/);
  });

  it("round-trips a stored at back into the input value", () => {
    expect(localInputFromAt("2026-11-01T03:30:00.000Z", IST)).toBe("2026-11-01T09:00");
    expect(localInputFromAt("2026-07-01T08:00:00.000Z", LONDON)).toBe("2026-07-01T09:00");
  });
});

describe("nextOccurrence and previews", () => {
  it("steps cron in the routine's zone across the UTC day boundary", () => {
    const next = nextOccurrence(
      { kind: "cron", expr: "0 9 * * *" },
      new Date("2026-10-20T10:00:00Z"),
      IST,
    );
    expect(next.toISOString()).toBe("2026-10-21T03:30:00.000Z");
  });

  it("keeps cron on the wall clock across a DST change", () => {
    const zone = "America/New_York";
    const before = nextOccurrence(
      { kind: "cron", expr: "0 9 * * *" },
      new Date("2026-10-31T12:00:00Z"),
      zone,
    );
    const after = nextOccurrence({ kind: "cron", expr: "0 9 * * *" }, before, zone);
    expect(before.toISOString()).toBe("2026-10-31T13:00:00.000Z");
    expect(after.toISOString()).toBe("2026-11-01T14:00:00.000Z");
  });

  it("steps interval by exact minutes and once stays at its instant", () => {
    const from = new Date("2026-10-19T16:31:07.000Z");
    expect(nextOccurrence({ kind: "interval", minutes: 15 }, from, IST).toISOString()).toBe(
      "2026-10-19T16:46:07.000Z",
    );
    expect(
      nextOccurrence({ kind: "once", at: "2026-11-01T03:30:00.000Z" }, from, IST).toISOString(),
    ).toBe("2026-11-01T03:30:00.000Z");
  });

  it("previews three successive fire times and none for manual", () => {
    const from = new Date("2026-10-19T16:31:00Z");
    const times = previewFireTimes({ kind: "interval", minutes: 15 }, from, IST);
    expect(times.map((t) => t.toISOString())).toEqual([
      "2026-10-19T16:46:00.000Z",
      "2026-10-19T17:01:00.000Z",
      "2026-10-19T17:16:00.000Z",
    ]);
    expect(previewFireTimes({ kind: "manual" }, from, IST)).toEqual([]);
  });
});

describe("isValidCron", () => {
  it("accepts 5-field expressions and rejects the rest", () => {
    expect(isValidCron("0 9 * * 1-5")).toBe(true);
    expect(isValidCron("*/15 * * * *")).toBe(true);
    expect(isValidCron("0 9 * * *")).toBe(true);
    expect(isValidCron("* * * * * *")).toBe(false);
    expect(isValidCron("0 9 * *")).toBe(false);
    expect(isValidCron("99 9 * * *")).toBe(false);
    expect(isValidCron("")).toBe(false);
  });
});

describe("friendly schedule sentence", () => {
  it("names a daily time with the zone's short name, once", () => {
    const now = new Date("2026-10-20T10:00:00Z");
    expect(friendlySchedule({ kind: "cron", expr: "0 9 * * *" }, IST, now)).toBe(
      "Every day at 09:00 IST",
    );
    expect(friendlySchedule({ kind: "cron", expr: "30 18 * * 1-5" }, IST, now)).toBe(
      "At 18:30, Monday through Friday IST",
    );
  });

  it("spells an old zone alias the way the zone picker does", () => {
    expect(canonicalTimeZone("Asia/Calcutta")).toBe("Asia/Kolkata");
    expect(canonicalTimeZone("Europe/London")).toBe("Europe/London");
  });
});
