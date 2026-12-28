import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { AppShell } from "@/components/shell/AppShell";
import { useBotsStore } from "@/store/bots";
import type { BotListEntry } from "../../../../apps/web/src/shared/api/bots";
import type { Task, TaskHandOver } from "../../../../apps/web/src/core-plugins/tasks/contract";
import { fakeApi } from "../../fakes/api";
import { signedInAs } from "../../fakes/viewer";
import { AppQueryProvider } from "../../query-provider";

const TRAVEL_BOT = {
  id: "bot-travel",
  name: "Travel Planner",
  pinned: false,
  approvals: 0,
  questions: 0,
  lastActivityAt: "2026-10-01T00:00:00.000Z",
} as unknown as BotListEntry;

const CODE_BOT = {
  id: "bot-code",
  name: "Code Assistant",
  pinned: false,
  approvals: 0,
  questions: 0,
  lastActivityAt: "2026-10-01T00:00:00.000Z",
} as unknown as BotListEntry;

const NEEDS_YOU_TASK: Task = {
  id: "t-urgent",
  title: "Approve production deploy",
  description: "",
  status: "in_progress",
  priority: "high",
  dueAt: null,
  completedAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-02T00:00:00.000Z",
  bot: { id: "bot-code", name: "Code Assistant" },
  conversationId: "task-urgent",
  origin: "you",
  phase: "running",
  ask: { kind: "approve", since: "2026-10-02T00:00:00.000Z", summary: "Approve: deploy" },
  unread: false,
  snoozedUntil: null,
  result: null,
  trouble: null,
  waitingFor: null,
  closeProposed: false,
  waits: { approvals: 1, questions: 0 },
  code: [],
};

const OPEN_TASK: Task = {
  ...NEEDS_YOU_TASK,
  id: "t-open",
  title: "Draft Q4 roadmap",
  phase: "todo",
  ask: null,
  bot: null,
  updatedAt: "2026-10-01T12:00:00.000Z",
  waits: { approvals: 0, questions: 0 },
};

let api: ReturnType<typeof fakeApi>;

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}

function renderShell(role: "owner" | "guest" = "owner") {
  signedInAs(api, role);
  render(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/chats"]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="*" element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </GrootUIProvider>,
    { wrapper: AppQueryProvider },
  );
}

beforeEach(() => {
  api = fakeApi();
  api.get("/bots", () => [TRAVEL_BOT, CODE_BOT]);
  api.get("/code/status", () => ({ harnesses: [] }));
  api.get("/models", () => ({ models: [], defaultModelId: null }));
  api.get("/tasks", () => ({ tasks: [OPEN_TASK, NEEDS_YOU_TASK], asks: [], needsYou: 1 }));
  api.get("/artifacts", () => []);
  api.get("/bots/bot-travel/chats", () => ({ chats: [] }));
  api.get("/bots/bot-code/chats", () => ({ chats: [] }));
  api.post("/tasks", (req) => {
    const body = req.body as { title: string; priority?: Task["priority"]; dueAt?: string };
    return {
      ...OPEN_TASK,
      id: "t-created",
      title: body.title,
      priority: body.priority ?? "medium",
      dueAt: body.dueAt ?? null,
    };
  });
  api.post("/tasks/hand-over", (req): TaskHandOver => {
    const body = req.body as { text: string; botId?: string };
    const bot =
      body.botId === "bot-travel"
        ? { id: "bot-travel", name: "Travel Planner" }
        : { id: "bot-code", name: "Code Assistant" };
    return {
      task: {
        ...OPEN_TASK,
        id: "t-handed",
        title: body.text,
        bot,
        phase: "running",
      },
      routed: body.botId ? "chosen" : "matched",
      alternative: null,
    };
  });
  useBotsStore.setState({ bots: [TRAVEL_BOT, CODE_BOT] });
});

afterEach(() => useCommandPaletteStore.setState({ open: false }));

describe("global command palette", () => {
  it("opens with ⌘K, puts Needs you items first, and jumps to a task", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });

    const listbox = await screen.findByRole("listbox");
    const urgentOption = await within(listbox).findByRole("option", {
      name: /Approve production deploy/,
    });
    const options = await within(listbox).findAllByRole("option");
    expect(options[0]).toBe(urgentOption);
    expect(urgentOption).toHaveTextContent("Code Assistant · Approve: deploy");

    await user.click(urgentOption);
    expect(screen.getByTestId("where")).toHaveTextContent("/tasks/t-urgent");
  });

  it("filters bots and pages and navigates on selection", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    });

    const input = await screen.findByPlaceholderText("Type a command or search…");
    await user.click(input);
    await user.paste("travel");

    const listbox = await screen.findByRole("listbox");
    const botOption = await within(listbox).findByRole("option", {
      name: /^Travel Planner\s*Chat$/,
    });
    await user.click(botOption);
    expect(screen.getByTestId("where")).toHaveTextContent("/chats/bot-travel");

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });
    const inputAgain = await screen.findByPlaceholderText("Type a command or search…");
    await user.click(inputAgain);
    await user.paste("vault");

    const vaultOption = await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /^Vault$/,
    });
    await user.click(vaultOption);
    expect(screen.getByTestId("where")).toHaveTextContent("/vault");
  });

  it("shows live parsed due date and priority pills and creates a quick to-do", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });

    const input = await screen.findByPlaceholderText("Type a command or search…");
    await user.click(input);
    await user.paste("Book dentist tomorrow 5pm !high");

    const listbox = await screen.findByRole("listbox");
    const addOption = await within(listbox).findByRole("option", { name: /Add to-do/ });
    expect(addOption).toHaveTextContent("Book dentist");
    expect(addOption).toHaveTextContent("Tomorrow");
    expect(addOption).toHaveTextContent("High");

    await user.click(addOption);

    await waitFor(() => expect(api.sent("POST", "/tasks")).toHaveLength(1));
    const payload = api.sent("POST", "/tasks")[0]!.body as {
      title: string;
      priority?: string;
      dueAt?: string;
    };
    expect(payload.title).toBe("Book dentist");
    expect(payload.priority).toBe("high");
    expect(payload.dueAt).toBeTruthy();
  });

  it("hands over free text automatically and lets the owner pick a specific bot", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });

    const input = await screen.findByPlaceholderText("Type a command or search…");
    await user.click(input);
    await user.paste("Check server health logs");

    const handOverOption = await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /Hand over.*Check server health logs/,
    });
    await user.click(handOverOption);

    await waitFor(() => expect(api.sent("POST", "/tasks/hand-over")).toHaveLength(1));
    expect(api.sent("POST", "/tasks/hand-over")[0]!.body).toEqual({
      text: "Check server health logs",
    });

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });

    const secondInput = await screen.findByPlaceholderText("Type a command or search…");
    await user.click(secondInput);
    await user.paste("Plan Tokyo itinerary");

    const pickBotOption = await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /Hand over to a specific bot/,
    });
    await user.click(pickBotOption);

    const botFilterInput = await screen.findByPlaceholderText("Filter bots…");
    expect(botFilterInput).toBeInTheDocument();
    const travelChoice = await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /Travel Planner/,
    });
    await user.click(travelChoice);

    await waitFor(() => expect(api.sent("POST", "/tasks/hand-over")).toHaveLength(2));
    expect(api.sent("POST", "/tasks/hand-over")[1]!.body).toEqual({
      text: "Plan Tokyo itinerary",
      botId: "bot-travel",
    });
  });

  it("lists the default bot first, marked, when picking a bot", async () => {
    const chief = { ...CODE_BOT, isDefault: true };
    api.get("/bots", () => [TRAVEL_BOT, chief]);
    useBotsStore.setState({ bots: [TRAVEL_BOT, chief] });
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");
    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });
    await user.click(await screen.findByPlaceholderText("Type a command or search…"));
    await user.paste("Plan my week");
    await user.click(
      await within(await screen.findByRole("listbox")).findByRole("option", {
        name: /Hand over to a specific bot/,
      }),
    );

    const options = await within(await screen.findByRole("listbox")).findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringMatching(/^Code Assistant.*Default bot/),
      expect.stringMatching(/^Auto/),
      expect.stringMatching(/^Travel Planner/),
    ]);
    await user.click(options[0]!);

    await waitFor(() => expect(api.sent("POST", "/tasks/hand-over")).toHaveLength(1));
    expect(api.sent("POST", "/tasks/hand-over")[0]!.body).toEqual({
      text: "Plan my week",
      botId: "bot-code",
    });
  });

  it("does not show quick task actions to guests", async () => {
    const user = userEvent.setup();
    renderShell("guest");
    await screen.findByTestId("where");

    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });

    const input = await screen.findByPlaceholderText("Type a command or search…");
    await user.click(input);
    await user.paste("Book dentist tomorrow !high");

    expect(await screen.findByText("No results found.")).toBeInTheDocument();
    expect(api.sent("POST", "/tasks")).toHaveLength(0);
    expect(api.sent("POST", "/tasks/hand-over")).toHaveLength(0);
  });

  it("opens a bot's chat when its name is typed and Enter pressed, over a task that mentions it", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");
    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });

    await user.click(await screen.findByPlaceholderText("Type a command or search…"));
    await user.paste("Code Assistant");
    await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /Approve production deploy/,
    });
    await user.keyboard("{Enter}");

    expect(screen.getByTestId("where")).toHaveTextContent("/chats/bot-code");
  });

  it("hands typed work to the default bot, and the toast offers the runner-up", async () => {
    const chief = { ...CODE_BOT, isDefault: true };
    api.get("/bots", () => [TRAVEL_BOT, chief]);
    useBotsStore.setState({ bots: [TRAVEL_BOT, chief] });
    api.post("/tasks/hand-over", (): TaskHandOver => ({
      task: { ...OPEN_TASK, id: "t-handed", bot: { id: "bot-code", name: "Code Assistant" } },
      routed: "chosen",
      alternative: { id: "bot-travel", name: "Travel Planner" },
    }));
    api.post("/tasks/:id/move", () => ({
      ...OPEN_TASK,
      bot: { id: "bot-travel", name: "Travel Planner" },
    }));
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");
    act(() => {
      fireEvent.keyDown(document.body, { key: "k", metaKey: true });
    });
    await user.click(await screen.findByPlaceholderText("Type a command or search…"));
    await user.paste("Book a hotel in Goa");

    const handOver = await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /^Hand over.*Book a hotel in Goa/,
    });
    expect(handOver).toHaveTextContent("Code Assistant");
    await user.click(handOver);

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/hand-over").map((request) => request.body)).toEqual([
        { text: "Book a hotel in Goa", botId: "bot-code" },
      ]),
    );
    await user.click(await screen.findByRole("button", { name: "Move to Travel Planner" }));
    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t-handed/move").map((request) => request.body)).toEqual([
        { botId: "bot-travel" },
      ]),
    );
  });

  it("makes a bot the default and starts new things from the palette", async () => {
    api.put("/bots/:id/default", () => ({ ...TRAVEL_BOT, isDefault: true }));
    const user = userEvent.setup();
    renderShell("owner");
    await screen.findByTestId("where");
    const run = async (typed: string, option: RegExp) => {
      act(() => {
        fireEvent.keyDown(document.body, { key: "k", metaKey: true });
      });
      await user.click(await screen.findByPlaceholderText("Type a command or search…"));
      await user.paste(typed);
      await user.click(
        await within(await screen.findByRole("listbox")).findByRole("option", { name: option }),
      );
    };

    await run("default", /^Make Travel Planner default/);
    await waitFor(() =>
      expect(api.sent("PUT", "/bots/bot-travel/default").map((request) => request.body)).toEqual([
        { isDefault: true },
      ]),
    );
    await run("new sched", /^New schedule/);
    expect(screen.getByTestId("where")).toHaveTextContent("/tasks?tab=scheduled&new=1");
    await run("memory", /^Travel Planner's memory/);
    expect(screen.getByTestId("where")).toHaveTextContent("/memory?bot=bot-travel");
    await run("password", /^Vault$/);
    expect(screen.getByTestId("where")).toHaveTextContent("/vault");
  });
});
