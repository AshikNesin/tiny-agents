import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, beforeEach, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import {
  TaskScheduled,
  useScheduled,
} from "../../../apps/web/src/core-plugins/tasks/web/TaskScheduled";
import { GrootUIProvider } from "@groot/ui/provider";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { Deleted } from "../../../apps/web/src/shared/api/common";
import type {
  Routine,
  RoutineHook,
  RoutineRun,
  RoutineRuns,
  RoutineRunStarted,
  RoutineWithPreview,
} from "../../../apps/web/src/core-plugins/routines/contract";
import { FIXED_NOW } from "../../test-clock";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const helperBot: BotListEntry = {
  id: "b1",
  conversationId: "c1",
  name: "Helper Bot",
  description: "",
  modelId: null,
  lastMessagePreview: null,
  lastActivityAt: FIXED_NOW,
  lastReadAt: null,
  unread: false,
  replying: false,
  approvals: 0,
  questions: 0,
  pinnedAt: null,
  isDefault: false,
};

const routine: Routine = {
  id: "r1",
  botId: "b1",
  botName: "Helper Bot",
  name: "morning-digest",
  prompt: "Summarize HN.",
  action: "ask",
  request: null,
  schedule: { kind: "cron", expr: "0 9 * * 1-5" },
  scheduleDescription: "At 09:00, Monday through Friday",
  tz: null,
  timeZone: "Asia/Kolkata",
  enabled: true,
  nextRunAt: "2026-10-21T03:30:00.000Z",
  done: false,
  blockedStreak: 0,
  lastTrouble: null,
  pausedReason: null,
  hasHook: false,
  progress: null,
  check: null,
  lastCheckedAt: null,
  tools: null,
  allowedTools: [],
  model: null,
  ends: null,
  runCount: 0,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

const run: RoutineRun = {
  id: "run1",
  routineId: "r1",
  routineName: "morning-digest",
  botName: "Helper Bot",
  scheduledFor: "2026-10-21T03:30:00.000Z",
  status: "delivered",
  trigger: "manual",
  requestId: "routine:r1:2026-10-21T03:30:00.000Z",
  startedAt: "2026-10-21T03:30:00.000Z",
  finishedAt: "2026-10-21T03:31:04.000Z",
  output: "Echo: done",
  error: null,
  conversationId: null,
  tokens: null,
};

function loadPage(routines: Routine[] = [routine], runs: RoutineRun[] = [run]) {
  api.get("/routines", () => routines);
  api.get("/routines/runs/recent", (): RoutineRuns => ({ runs }));
  api.post("/routines", (): RoutineWithPreview => ({ ...routine, nextFireTimes: [] }));
  api.patch("/routines/:id", (): RoutineWithPreview => ({ ...routine, nextFireTimes: [] }));
  api.post("/routines/:id/run", (): RoutineRunStarted => ({ runId: "run2" }));
  api.delete("/routines/:id", (): Deleted => ({ deleted: true }));
}

const created = () => api.sent("POST", "/routines");

function Scheduled() {
  return <TaskScheduled {...useScheduled(null)} />;
}

function mount() {
  return render(
    <React.StrictMode>
      <AppQueryProvider>
        <MemoryRouter>
          <GrootUIProvider>
            <Scheduled />
          </GrootUIProvider>
        </MemoryRouter>
      </AppQueryProvider>
    </React.StrictMode>,
  );
}

function pickBot(user: ReturnType<typeof userEvent.setup>) {
  return user
    .click(screen.getByRole("combobox", { name: "Bot" }))
    .then(() => screen.findByRole("option", { name: "Helper Bot" }))
    .then((option) => user.click(option));
}

async function fillBasics(user: ReturnType<typeof userEvent.setup>) {
  await pickBot(user);
  await user.type(screen.getByLabelText(/^Name/), "e2e-routine");
  await user.type(screen.getByLabelText("Prompt"), "say the thing");
}

async function setZone(user: ReturnType<typeof userEvent.setup>, zone: string) {
  const field = screen.getByLabelText("Time zone");
  await user.clear(field);
  await user.type(field, zone);
}

async function pick(user: ReturnType<typeof userEvent.setup>, action: string) {
  await user.click(await screen.findByRole("button", { name: /^Actions for / }));
  await user.click(await screen.findByRole("menuitem", { name: action }));
}

describe("Scheduled work on Home", { timeout: 15_000 }, () => {
  beforeEach(() => {
    api = fakeApi();
    api.get("/bots", () => [helperBot]);
  });

  it("says the schedules failed to load, not that nothing is scheduled, and retries", async () => {
    let fail = true;
    api.get("/routines", () => {
      if (fail) throw new ApiFailure(500, "Internal server error");
      return [routine];
    });
    api.get("/routines/runs/recent", (): RoutineRuns => ({ runs: [] }));
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("Couldn't load schedules")).toBeTruthy();
    expect(screen.queryByText("Nothing is scheduled")).toBeNull();

    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect((await screen.findAllByText("morning-digest")).length).toBeGreaterThan(0);
  });

  it("renders schedule cards and recent executions in IST", async () => {
    loadPage([routine, { ...routine, id: "r2", name: "evening-digest" }]);
    mount();

    expect(await screen.findAllByText(/Next run Wed, 21 Oct 2026, 09:00 IST/)).toHaveLength(2);
    expect(screen.getAllByText("morning-digest").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Helper Bot · At 09:00, Monday through Friday IST").length).toBe(2);
    expect(screen.getByText(/took 1m 4s/)).toBeTruthy();
    expect(screen.getByText("sent you a message")).toBeTruthy();
    expect(screen.getByText("manual")).toBeTruthy();
  });

  it("notes one failed run quietly with the next run, and points to Needs you once it asks", async () => {
    loadPage(
      [
        {
          ...routine,
          name: "failed-once",
          nextRunAt: "2026-11-07T01:30:00.000Z",
          blockedStreak: 1,
          lastTrouble: { status: "failed", at: "2026-11-06T01:30:00.000Z" },
        },
        {
          ...routine,
          id: "r2",
          name: "failed-twice",
          nextRunAt: "2026-11-07T01:30:00.000Z",
          blockedStreak: 2,
          lastTrouble: { status: "failed", at: "2026-11-06T01:30:00.000Z" },
        },
      ],
      [],
    );
    mount();

    const row = (name: string) =>
      screen.getByRole("button", { name: `Edit ${name}` }).closest("li")!;
    expect(
      await screen.findByText("Failed once at 07:00 · runs again tomorrow 07:00"),
    ).toBeInTheDocument();
    expect(within(row("failed-once")).queryByText("Needs attention")).toBeNull();
    expect(
      within(row("failed-twice")).getByText("In Needs you · Next run Sat, 07 Nov 2026, 07:00 IST"),
    ).toBeInTheDocument();
    expect(within(row("failed-twice")).getByText("Needs attention")).toBeInTheDocument();
  });

  it("renders a recent run's markdown output with no link to the retired Traces page", async () => {
    loadPage(
      [routine],
      [
        {
          ...run,
          output: "**3 new** issues, see [the board](https://board.test/x)",
          conversationId: "42",
        },
      ],
    );
    mount();

    expect(await screen.findByText("3 new")).toHaveAttribute("data-streamdown", "strong");
    expect(screen.getByRole("link", { name: "the board" })).toHaveAttribute(
      "href",
      "https://board.test/x",
    );
    expect(screen.queryByText(/\*\*3 new\*\*/)).toBeNull();
    expect(screen.queryByRole("link", { name: "View trace" })).toBeNull();
  });

  const webhook: Routine = {
    ...routine,
    id: "r9",
    name: "inbox",
    schedule: { kind: "manual" },
    scheduleDescription: "Only when run by hand or by its webhook",
    nextRunAt: null,
    hasHook: true,
  };

  it("a webhook routine makes a signed URL by default and shows URL and secret once", async () => {
    loadPage([webhook], []);
    api.post("/routines/:id/hook", (): RoutineHook => ({
      url: "https://app.test/api/v1/routines/hooks/tok123",
      secret: "whsec_c2VjcmV0",
    }));
    const user = userEvent.setup();
    mount();

    expect(
      await screen.findByText("Runs when you start it or its webhook URL is called"),
    ).toBeTruthy();
    await pick(user, "Webhook URL");
    expect(api.sent("POST", "/routines/r9/hook")).toEqual([]);
    expect(screen.getByText("A new URL stops the old one from working.")).toBeTruthy();
    expect(
      screen.getByRole("switch", { name: "Sign deliveries" }).getAttribute("aria-checked"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "Make new URL" }));

    const field = await screen.findByLabelText("Webhook URL");
    expect((field as HTMLInputElement).value).toBe("https://app.test/api/v1/routines/hooks/tok123");
    const secret = screen.getByLabelText("Signing secret");
    expect((secret as HTMLInputElement).value).toBe("whsec_c2VjcmV0");
    expect(api.sent("POST", "/routines/r9/hook").map((call) => call.body)).toEqual([
      { signed: true },
    ]);
  });

  it("turning signing off makes an unsigned URL with no secret", async () => {
    loadPage([webhook], []);
    api.post("/routines/:id/hook", (): RoutineHook => ({
      url: "https://app.test/api/v1/routines/hooks/tok456",
      secret: null,
    }));
    const user = userEvent.setup();
    mount();

    await pick(user, "Webhook URL");
    await user.click(screen.getByRole("switch", { name: "Sign deliveries" }));
    await user.click(screen.getByRole("button", { name: "Make new URL" }));

    expect(await screen.findByLabelText("Webhook URL")).toBeTruthy();
    expect(screen.queryByLabelText("Signing secret")).toBeNull();
    expect(api.sent("POST", "/routines/r9/hook").map((call) => call.body)).toEqual([
      { signed: false },
    ]);
  });

  it("creates a manual routine from the Manual schedule tab", async () => {
    loadPage([], []);
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole("button", { name: /New schedule/ }));
    await fillBasics(user);
    await user.click(screen.getByRole("tab", { name: "Manual" }));
    expect(screen.getByText(/No clock: runs when you press Run now/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toMatchObject({ schedule: { kind: "manual" } });
  });

  it("editing shows the routine's progress note, and clearing it saves null", async () => {
    loadPage([{ ...routine, progress: "Done: links 1-5. Next: 6." }], []);
    const user = userEvent.setup();
    mount();
    await pick(user, "Edit");
    const note = await screen.findByLabelText("Progress note");
    expect((note as HTMLTextAreaElement).value).toBe("Done: links 1-5. Next: 6.");
    await user.clear(note);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.sent("PATCH", "/routines/r1")).toHaveLength(1));
    expect(api.sent("PATCH", "/routines/r1")[0]!.body).toMatchObject({ progress: null });
  });

  it("says which page a checked routine watches and when it last looked", async () => {
    loadPage(
      [
        {
          ...routine,
          check: { url: "https://example.com/feed" },
          lastCheckedAt: "2026-10-21T03:30:00.000Z",
        },
      ],
      [],
    );
    mount();
    expect(
      await screen.findByText(
        "Only when https://example.com/feed changes · checked Wed, 21 Oct 2026, 09:00 IST",
      ),
    ).toBeTruthy();
  });

  it("shows what a run spent in tokens beside how long it took", async () => {
    loadPage([routine], [{ ...run, tokens: 42_300 }]);
    mount();
    expect(await screen.findByText(/took 1m 4s · 42K tokens/)).toBeTruthy();
  });

  it("creates a routine with the compiled interval schedule", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));

    await fillBasics(user);
    await setZone(user, "Asia/Kolkata");
    await user.click(screen.getByRole("tab", { name: "Interval" }));
    const minutes = await screen.findByLabelText(/interval minutes/i);
    await user.clear(minutes);
    await user.type(minutes, "90");

    expect(await screen.findByText("Every 90 minutes")).toBeTruthy();
    expect(screen.getAllByText(/IST$/).length).toBeGreaterThanOrEqual(3);

    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toEqual(
      expect.objectContaining({
        botId: "b1",
        name: "e2e-routine",
        prompt: "say the thing",
        schedule: { kind: "interval", minutes: 90 },
        tz: "Asia/Kolkata",
      }),
    );
  });

  it("compiles the daily preset to a 5-field cron and previews the next runs", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));

    await user.click(screen.getByRole("tab", { name: "Daily" }));
    await fillBasics(user);
    await setZone(user, "Asia/Kolkata");
    await user.click(screen.getByRole("combobox", { name: "Time" }));
    await user.click(await screen.findByRole("option", { name: "18:30" }));

    expect(await screen.findByText("Every day at 18:30 IST")).toBeTruthy();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText(/^\w{3}, .*\d{2}:\d{2} IST$/).length).toBe(3);

    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toMatchObject({ schedule: { kind: "cron", expr: "30 18 * * *" } });
  });

  it("reads a once time in the routine's zone and sends the instant", async () => {
    const year = new Date().getUTCFullYear() + 1;
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));

    await user.click(await screen.findByRole("tab", { name: "Once" }));
    await setZone(user, "Asia/Kolkata");
    const at = screen.getByLabelText(/run at/i);
    await user.clear(at);
    await user.type(at, `${year}-11-01T09:00`);

    expect((await screen.findAllByText(`01 Nov ${year}, 09:00 IST`, { exact: false })).length).toBe(
      2,
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText(`01 Nov ${year}, 09:00 IST`, { exact: false }).length).toBe(
      2,
    );
    await fillBasics(user);
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toMatchObject({
      schedule: { kind: "once", at: `${year}-11-01T03:30:00.000Z` },
      tz: "Asia/Kolkata",
    });
  });

  it("toggles enabled off and back on through update", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    const updates = () => api.sent("PATCH", "/routines/r1").map((request) => request.body);
    let saved: Routine = routine;
    api.get("/routines", () => [saved]);
    api.patch("/routines/:id", (): RoutineWithPreview => {
      saved = saved.enabled ? { ...routine, enabled: false, nextRunAt: null } : routine;
      return { ...saved, nextFireTimes: [] };
    });

    const toggle = await screen.findByRole("switch", { name: /pause morning-digest/i });
    await user.click(toggle);
    const resumeToggle = await screen.findByRole("switch", {
      name: /resume morning-digest/i,
    });
    await user.click(resumeToggle);

    await waitFor(() => expect(updates()).toEqual([{ enabled: false }, { enabled: true }]));
  });

  it("runs now and records the action", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await pick(user, "Run now");
    await waitFor(() => expect(api.sent("POST", "/routines/r1/run")).toHaveLength(1));
  });

  it("shows a started run's result without a reload", async () => {
    const running: RoutineRun = {
      ...run,
      status: "running",
      finishedAt: null,
      output: null,
    };
    api.get("/routines", () => [routine]);
    api.get("/routines/runs/recent", (): RoutineRuns => ({
      runs: api.sent("GET", "/routines/runs/recent").length === 1 ? [running] : [run],
    }));
    mount();

    expect(await screen.findByText("running")).toBeTruthy();
    expect(
      await screen.findByText("sent you a message", undefined, { timeout: 6_000 }),
    ).toBeTruthy();
    expect(screen.queryByText("running")).toBeNull();
  });

  it("shows a run that failed to start, without a reload", async () => {
    const failed: RoutineRun = {
      ...run,
      id: "run2",
      status: "failed",
      output: null,
      error: "The check URL could not be fetched",
    };
    api.get("/routines", () => [routine]);
    api.get("/routines/runs/recent", (): RoutineRuns => ({
      runs: api.sent("POST", "/routines/r1/run").length > 0 ? [failed, run] : [run],
    }));
    api.post("/routines/:id/run", () => {
      throw new ApiFailure(409, "Not started: The check URL could not be fetched");
    });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await pick(user, "Run now");

    expect(
      await screen.findByText("Not started: The check URL could not be fetched"),
    ).toBeInTheDocument();
    expect(await screen.findByText("failed")).toBeInTheDocument();
  });

  it("creates a schedule with Cmd+Enter in the prompt", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));
    await screen.findByRole("dialog", { name: "New schedule" });
    await user.type(screen.getByLabelText("Prompt"), "say the thing");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(await screen.findByText("Schedule created")).toBeInTheDocument();
    expect(created()).toHaveLength(1);
    expect(created()[0]!.body).toMatchObject({ prompt: "say the thing" });
  });

  it("creates a schedule when Enter is pressed in the name field", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));
    await screen.findByRole("dialog", { name: "New schedule" });
    await user.type(screen.getByLabelText("Prompt"), "say the thing");
    await user.type(screen.getByLabelText(/^Name/), "digest{Enter}");
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toMatchObject({ name: "digest", prompt: "say the thing" });
  });

  it("calls it a schedule in the editor and its toasts", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));
    expect(await screen.findByRole("dialog", { name: "New schedule" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Prompt"), "say the thing");
    await user.click(screen.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("Schedule created")).toBeInTheDocument();
  });

  it("deletes a schedule at once and holds the delete, sent with keepalive if the page closes", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await pick(user, "Delete");

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await screen.findByText("Nothing is scheduled")).toBeInTheDocument();
    expect(await screen.findByText("Deleted")).toBeInTheDocument();
    expect(api.sent("DELETE", "/routines/r1")).toHaveLength(0);

    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() =>
      expect(api.sent("DELETE", "/routines/r1").map((request) => request.keepalive)).toEqual([
        true,
      ]),
    );
  });

  it("puts the schedule back on Undo and never deletes it", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();

    await pick(user, "Delete");
    await user.click(await screen.findByRole("button", { name: "Undo" }));

    const list = await screen.findByRole("list", { name: "Scheduled work" });
    expect(within(list).getByText("morning-digest")).toBeInTheDocument();
    window.dispatchEvent(new Event("pagehide"));
    expect(api.sent("DELETE", "/routines/r1")).toHaveLength(0);
  });

  it("flips the switch before the server answers, and back with a message when it refuses", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    let answer: (fail: boolean) => void = () => undefined;
    api.patch(
      "/routines/:id",
      () =>
        new Promise((resolve, reject) => {
          answer = (fail) =>
            fail
              ? reject(new ApiFailure(500, "The scheduler is down"))
              : resolve({ ...routine, nextFireTimes: [] });
        }),
    );
    mount();

    await user.click(await screen.findByRole("switch", { name: "Pause morning-digest" }));

    const paused = screen.getByRole("switch", { name: "Resume morning-digest" });
    expect(paused.getAttribute("aria-checked")).toBe("false");
    answer(true);
    expect(await screen.findByText("The scheduler is down")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Pause morning-digest" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("clears an unsaved new routine when the editor is opened again", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));
    await user.type(screen.getByLabelText("Prompt"), "leftover draft");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: /new schedule/i }));
    expect((screen.getByLabelText("Prompt") as HTMLTextAreaElement).value).toBe("");
  });

  it("starts a new routine daily on the only bot and names it from the prompt", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));

    expect(screen.getByRole("tab", { name: "Daily" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Bot" }).textContent).toContain("Helper Bot"),
    );
    await user.type(
      screen.getByLabelText("Prompt"),
      "Summarize what changed in my repos overnight and flag anything urgent",
    );
    await user.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toMatchObject({
      botId: "b1",
      name: "Summarize what changed in my repos",
      schedule: { kind: "cron" },
    });
  });

  it("repeats weekly on the days picked as chips", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));
    await fillBasics(user);
    await setZone(user, "Asia/Kolkata");
    await user.click(screen.getByRole("tab", { name: "Weekly" }));
    expect(screen.getByRole("button", { name: "Monday" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(screen.getByRole("button", { name: "Wednesday" }));
    await user.click(screen.getByRole("button", { name: "Friday" }));
    expect(
      await screen.findByText("At 09:00, only on Monday, Wednesday, and Friday IST"),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0]!.body).toMatchObject({ schedule: { kind: "cron", expr: "0 9 * * 1,3,5" } });
  });

  it("shows a weekday routine's days as pressed chips when editing", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await pick(user, "Edit");
    const pressed = (await screen.findAllByRole("button", { pressed: true })).map((b) =>
      b.getAttribute("aria-label"),
    );
    expect(pressed).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
  });

  it("starts a new routine on the default bot with the prompt focused", async () => {
    api.get("/bots", () => [
      helperBot,
      { ...helperBot, id: "b2", name: "Main Bot", isDefault: true },
    ]);
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: /new schedule/i }));
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Bot" }).textContent).toContain("Main Bot"),
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Prompt"));
  });

  it("opens the editor when the routine's name is clicked", async () => {
    loadPage();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    mount();
    await user.click(await screen.findByRole("button", { name: "Edit morning-digest" }));
    expect(await screen.findByRole("heading", { name: /Edit schedule/ })).toBeTruthy();
  });
});
