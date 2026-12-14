/**
 * @vitest-environment jsdom
 *
 * Terminal, Computer and Browser are primary sidebar rows, listed only while
 * their feature is on in Settings, Features: each is opt-in. The account menu
 * holds the theme, feedback and log out, and no pages.
 */
import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import type { Features, FeaturesData } from "../../../../apps/web/src/shared/api/options";
import { fakeApi } from "../../fakes/api";
import { AppQueryProvider } from "../../query-provider";
import { signedInAs } from "../../fakes/viewer";

const OFF: Features = {
  sandbox: false,
  browser: false,
  computer: false,
  webSearch: false,
  voice: false,
};

function serve(features: Partial<Features>) {
  const api = fakeApi();
  served = api;
  signedInAs(api, "owner");
  api.get("/features", (): FeaturesData => ({
    features: { ...OFF, ...features },
    switches: [],
    plugins: [],
    sandboxPlaces: [],
    browserPlaces: [],
  }));
}

let served: ReturnType<typeof fakeApi>;

async function loaded() {
  await waitFor(() => {
    expect(served.sent("GET", "/people/me")).not.toHaveLength(0);
    expect(served.sent("GET", "/features")).not.toHaveLength(0);
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}

function renderSidebar() {
  return render(
    <AppQueryProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/chats"]}>
          <Routes>
            <Route path="/chats/*" element={<AppSidebar />} />
            <Route path="/terminal" element={<p>terminal page</p>} />
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </AppQueryProvider>,
  );
}

beforeEach(() => {
  useCodeStore.setState({ harnesses: [], statuses: {}, threads: null });
  useBotsStore.setState({ bots: [] });
});
afterEach(() => window.localStorage.clear());

const rows = () =>
  within(screen.getByRole("navigation", { name: "Primary" }))
    .getAllByRole("link")
    .map((link) => link.textContent);

describe("the tool pages in the sidebar", () => {
  it("leaves out Terminal, Computer and Browser while their features are off", async () => {
    serve({});
    renderSidebar();
    await loaded();
    expect(rows()).toEqual(["Home", "Artifacts"]);
  });

  it("lists each one once its feature is on, and opens it", async () => {
    serve({ sandbox: true, browser: true, computer: true });
    renderSidebar();
    await loaded();
    await waitFor(() =>
      expect(rows()).toEqual(["Home", "Artifacts", "Terminal", "Computer", "Browser"]),
    );

    await userEvent.setup().click(screen.getByRole("link", { name: "Terminal" }));

    expect(await screen.findByText("terminal page")).toBeTruthy();
  });

  it("keeps the rows this browser saw last while the features are still on their way", async () => {
    const api = fakeApi();
    signedInAs(api, "owner");
    api.get("/features", () => new Promise<never>(() => {}));
    window.localStorage.setItem(
      "tiny-agents:nav-features",
      JSON.stringify({ ...OFF, browser: true }),
    );

    renderSidebar();

    await waitFor(() => expect(rows()).toEqual(["Home", "Artifacts", "Browser"]));
  });

  it("remembers the features it loaded for the next visit", async () => {
    serve({ sandbox: true });
    renderSidebar();
    await loaded();

    await waitFor(() =>
      expect(JSON.parse(window.localStorage.getItem("tiny-agents:nav-features") ?? "{}")).toEqual({
        ...OFF,
        sandbox: true,
      }),
    );
  });

  it("lists Browser alone when only Browser is on", async () => {
    serve({ browser: true });
    renderSidebar();
    await loaded();
    await waitFor(() => expect(rows()).toEqual(["Home", "Artifacts", "Browser"]));
  });
});

describe("the account menu", () => {
  it("holds the theme, feedback, keyboard shortcuts and log out, and a gear beside it opens Settings", async () => {
    serve({ sandbox: true, browser: true, computer: true });
    renderSidebar();
    await loaded();

    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");

    await userEvent.setup().click(screen.getByRole("button", { name: "Account" }));
    const menu = await screen.findByRole("menu");
    const themes = await within(menu).findAllByRole("menuitemradio");
    expect(themes.map((item) => item.textContent?.trim())).toEqual(["Light", "Dark", "System"]);
    const actions = await within(menu).findAllByRole("menuitem");
    expect(actions.map((item) => item.textContent?.trim())).toEqual([
      "Send feedback",
      expect.stringMatching(/^Keyboard shortcuts/),
      "Log out",
    ]);
  });
});
