/**
 * @vitest-environment jsdom
 *
 * Settings → Account signs you out, ⌘/ opens one keyboard-shortcuts sheet, and
 * a phone's page header says when something waits on the owner.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { AppShell } from "@/components/shell/AppShell";
import { NavButton } from "@/components/shell/NavButton";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import { useKeyCommands } from "@/components/keys";
import { fakeApi } from "../../fakes/api";
import { signedInAs } from "../../fakes/viewer";
import { AppQueryProvider } from "../../query-provider";

vi.mock("@/lib/sse", async () => (await import("../../fakes/sse")).sseModule);

let api: ReturnType<typeof fakeApi>;

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

function renderShell(path: string) {
  signedInAs(api, "owner");
  render(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/settings/*" element={<SettingsPage />} />
              <Route path="*" element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </GrootUIProvider>,
    { wrapper: AppQueryProvider },
  );
}

function renderHeader(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <header>
        <NavButton />
        <h1>Page</h1>
      </header>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  api = fakeApi();
  api.get("/bots", () => []);
  api.get("/code/status", () => ({ harnesses: [] }));
  api.get("/models", () => ({ models: [], defaultModelId: null }));
  api.get("/tasks", () => []);
  api.post("/auth/logout", () => ({}));
  useBotsStore.setState({ bots: [] });
  useUiStore.setState({ needsYou: 0, botDialogOpen: false });
  useKeyCommands.setState({ helpOpen: false });
});

describe("Settings → Account", () => {
  it("signs the owner out and lands on the login page", async () => {
    renderShell("/settings/account");
    const signOut = await screen.findByRole("button", { name: "Sign out" });
    await userEvent.click(signOut);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/login"));
    expect(api.sent("POST", "/auth/logout")).toHaveLength(1);
  });

  it("holds the theme and passkeys on the one Account page, and old links land there", async () => {
    renderShell("/settings/appearance");
    expect(await screen.findByRole("heading", { name: "Account", level: 1 })).toBeInTheDocument();
    expect(await screen.findByText("Theme")).toBeInTheDocument();
    expect(await screen.findByText("Your passkeys")).toBeInTheDocument();
  });
});

describe("the keyboard shortcuts sheet", () => {
  it("opens with ⌘/ and lists the keys that work everywhere and in the message box", async () => {
    renderShell("/tasks");
    await screen.findByRole("navigation", { name: "Primary" });
    act(() => {
      fireEvent.keyDown(document.body, { key: "/", metaKey: true, ctrlKey: true });
    });
    const sheet = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    const keys = within(sheet).getByTestId("shortcuts");
    expect(keys).toHaveTextContent("Search and commands");
    expect(keys).toHaveTextContent("Show or hide the sidebar");
    expect(keys).toHaveTextContent("New line");
    expect(keys).toHaveTextContent("Stop the reply");
    expect(keys).toHaveTextContent("New bot");
  });

  it("opens New bot with Alt+N from anywhere, and says so on the sidebar's + button", async () => {
    renderShell("/tasks");
    await screen.findByRole("navigation", { name: "Primary" });
    expect(screen.getByRole("button", { name: "New bot" })).toHaveAttribute(
      "title",
      expect.stringMatching(/^New bot \((⌥N|Alt\+N)\)$/),
    );

    await userEvent.keyboard("{Alt>}n{/Alt}");

    expect(await screen.findByRole("dialog", { name: /New bot/ })).toBeInTheDocument();
  });

  it("opens from the account menu", async () => {
    renderShell("/tasks");
    await userEvent.click(await screen.findByRole("button", { name: "Account" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Keyboard shortcuts/ }));
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  });
});

describe("a page header on a phone", () => {
  it("links to Home with how many things need the owner", () => {
    useUiStore.setState({ needsYou: 2 });
    renderHeader("/artifacts");
    expect(screen.getByRole("link", { name: "2 need you" })).toHaveAttribute("href", "/tasks");
  });

  it("says nothing when nothing waits, or on Home itself", () => {
    renderHeader("/artifacts");
    expect(screen.queryByRole("link", { name: /need/ })).toBeNull();
    cleanup();
    useUiStore.setState({ needsYou: 3 });
    renderHeader("/tasks");
    expect(screen.queryByRole("link", { name: /need/ })).toBeNull();
  });
});

describe("every page's header", () => {
  it("shows how many things need the owner on a settings page too", async () => {
    api.get("/bots", () => [
      {
        id: "b1",
        conversationId: "c1",
        name: "Helper",
        description: "",
        modelId: null,
        lastMessagePreview: null,
        lastActivityAt: "2026-10-21T03:30:00.000Z",
        lastReadAt: null,
        unread: false,
        replying: false,
        approvals: 1,
        questions: 0,
        pinnedAt: null,
        isDefault: false,
      },
    ]);
    renderShell("/settings/account");

    expect(await screen.findByRole("link", { name: "1 needs you" })).toHaveAttribute(
      "href",
      "/tasks",
    );
  });

  it("starts with a link that skips to the page content", async () => {
    renderShell("/settings/account");
    const skip = await screen.findByRole("link", { name: "Skip to content" });
    expect(skip).toHaveAttribute("href", "#main");
    expect(document.getElementById("main")?.tagName).toBe("MAIN");
  });
});
