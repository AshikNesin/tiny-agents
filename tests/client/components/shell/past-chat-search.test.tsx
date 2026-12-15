import React from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { AppShell } from "@/components/shell/AppShell";
import { useBotsStore } from "@/store/bots";
import type { BotListEntry, PastChatList } from "../../../../apps/web/src/shared/api/bots";
import { fakeApi } from "../../fakes/api";
import { signedInAs } from "../../fakes/viewer";
import { AppQueryProvider } from "../../query-provider";

vi.mock("@/lib/sse", async () => (await import("../../fakes/sse")).sseModule);

const TRIP = {
  id: "trip-bot",
  name: "Trip Bot",
  pinned: false,
} as unknown as BotListEntry;

let api: ReturnType<typeof fakeApi>;

function Where() {
  const { pathname, search } = useLocation();
  return (
    <>
      <output data-testid="where">{pathname}</output>
      <output data-testid="search">{search}</output>
    </>
  );
}

function renderShell(role: "owner" | "guest", at = "/tasks") {
  signedInAs(api, role);
  render(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[at]}>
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
  api.get("/bots", () => [TRIP]);
  api.get("/code/status", () => ({ harnesses: [] }));
  api.get("/models", () => ({ models: [], defaultModelId: null }));
  api.get("/bots/trip-bot/chats", (): PastChatList => ({
    chats: [
      {
        id: "chat-goa",
        title: "Goa trip",
        startedAt: "2026-10-12T10:00:00.000Z",
        endedAt: "2026-10-20T10:00:00.000Z",
        lastMessagePreview: "Booked the 6:40 flight to Panaji",
        messageCount: 34,
      },
    ],
  }));
  useBotsStore.setState({ bots: [TRIP] });
});

afterEach(() => useCommandPaletteStore.setState({ open: false, query: "" }));

const openPalette = async () => {
  await act(async () => useCommandPaletteStore.setState({ open: true }));
  return screen.findByPlaceholderText("Type a command or search…");
};

describe("past chats in the command palette", () => {
  it("finds a past chat by words from its last message and opens it read-only", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    const input = await openPalette();

    await user.click(input);
    await user.paste("panaji flight");

    const listbox = await screen.findByRole("listbox");
    const option = await within(listbox).findByRole("option", { name: /Goa trip/ });
    expect(option).toHaveTextContent("Trip Bot · ");
    await user.click(option);

    expect(screen.getByTestId("where")).toHaveTextContent("/chats/trip-bot/history/chat-goa");
  });

  it("finds it by its title too", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    const input = await openPalette();

    await user.click(input);
    await user.paste("goa");

    expect(
      await within(await screen.findByRole("listbox")).findByRole("option", { name: /Goa trip/ }),
    ).toBeInTheDocument();
  });

  it("loads no past chats until the palette opens", async () => {
    renderShell("owner");
    await screen.findByTestId("where");
    expect(api.sent("GET", "/bots/trip-bot/chats")).toHaveLength(0);
    await openPalette();
    await screen.findByRole("option", { name: /Goa trip/ });
    expect(api.sent("GET", "/bots/trip-bot/chats")).toHaveLength(1);
  });

  it("offers a guest no past chats", async () => {
    const user = userEvent.setup();
    renderShell("guest");
    const input = await openPalette();
    await user.click(input);
    await user.paste("goa");
    expect(await screen.findByText("No results found.")).toBeInTheDocument();
    expect(api.sent("GET", "/bots/trip-bot/chats")).toHaveLength(0);
  });
});

describe("the open chat in the command palette", () => {
  it("finds a message of the chat you are in and jumps to it", async () => {
    api.get("/bots/trip-bot/search", (request) =>
      request.query.get("q") === "ferry"
        ? {
            hits: [
              {
                id: "e42",
                role: "assistant",
                text: "The ferry to Havelock leaves at 6:20 from Port Blair.",
                createdAt: Date.now(),
              },
            ],
          }
        : { hits: [] },
    );
    const user = userEvent.setup();
    renderShell("owner", "/chats/trip-bot");
    const input = await openPalette();

    await user.click(input);
    await user.paste("ferry");

    const listbox = await screen.findByRole("listbox");
    const option = await within(listbox).findByRole("option", { name: /ferry to Havelock/ });
    expect(option).toHaveTextContent("Trip Bot · ");
    await user.click(option);

    expect(screen.getByTestId("where")).toHaveTextContent("/chats/trip-bot");
    expect(screen.getByTestId("search")).toHaveTextContent("?message=e42");
  });

  it("searches no chat from a page that is not one", async () => {
    const user = userEvent.setup();
    renderShell("owner", "/tasks");
    const input = await openPalette();
    await user.click(input);
    await user.paste("ferry");
    await screen.findAllByRole("option", { name: /Hand over/ });
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(api.sent("GET", "/bots/trip-bot/search")).toHaveLength(0);
  });
});

describe("the Scheduled tab in the command palette", () => {
  it("takes the owner to Home's Scheduled tab", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    const input = await openPalette();

    await user.click(input);
    await user.paste("sched");
    await user.click(await screen.findByRole("option", { name: "Scheduled" }));

    expect(screen.getByTestId("where")).toHaveTextContent("/tasks");
    expect(screen.getByTestId("search")).toHaveTextContent("?tab=scheduled");
  });
});

describe("bots in the command palette", () => {
  it("tells a bot named Home apart from the Home page", async () => {
    const home = { ...TRIP, id: "home-bot", name: "Home" } as BotListEntry;
    api.get("/bots", () => [home]);
    useBotsStore.setState({ bots: [home] });
    const user = userEvent.setup();
    renderShell("owner");
    const input = await openPalette();

    await user.click(input);
    await user.paste("home");
    const listbox = await screen.findByRole("listbox");
    const chat = await within(listbox).findByRole("option", { name: /^Home\s*Chat$/ });
    expect(await within(listbox).findAllByRole("option", { name: "Home" })).toHaveLength(1);
    await user.click(chat);

    expect(screen.getByTestId("where")).toHaveTextContent("/chats/home-bot");
  });
});
