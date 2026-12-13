/**
 * @vitest-environment jsdom
 *
 * The account menu lists Terminal, Computer and Browser only while their
 * feature is on in Settings → Features: each is opt-in.
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { AppSidebar } from "@/components/shell/AppSidebar";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import { useUiStore } from "@/store/ui";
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
  useUiStore.setState({ lastPath: { chat: "/chats", code: "/code" } });
});
afterEach(() => window.localStorage.clear());

async function menu() {
  await userEvent.setup().click(screen.getByRole("button", { name: "Account and navigation" }));
  return (await screen.findAllByRole("menuitem")).map((item) => item.textContent?.trim());
}

describe("the tool pages in the account menu", () => {
  it("leaves out Terminal, Computer and Browser while their features are off", async () => {
    serve({});
    renderSidebar();
    await loaded();
    expect(await menu()).toEqual([
      "Log out",
      "Routines",
      "Skills",
      "Memory",
      "Traces",
      "Connections",
      "Vault",
      "Settings",
      "Send feedback",
    ]);
    expect(screen.queryByRole("link", { name: "Terminal" })).toBeNull();
  });

  it("lists each one once its feature is on, and opens it", async () => {
    serve({ sandbox: true, browser: true, computer: true });
    renderSidebar();
    await loaded();
    expect((await menu()).slice(1, 4)).toEqual(["Terminal", "Computer", "Browser"]);
    expect(screen.queryByRole("link", { name: "Terminal" })).toBeNull();

    await userEvent.setup().click(await screen.findByRole("menuitem", { name: "Terminal" }));

    expect(await screen.findByText("terminal page")).toBeTruthy();
  });

  it("lists Browser alone when only Browser is on", async () => {
    serve({ browser: true });
    renderSidebar();
    await loaded();
    expect((await menu()).slice(1, 3)).toEqual(["Browser", "Routines"]);
  });
});
