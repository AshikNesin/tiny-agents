/**
 * @vitest-environment jsdom
 *
 * The chat sidebar links to Terminal, Computer and Browser only while their
 * feature is on in Settings → Features: each is opt-in.
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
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

describe("feature links in the sidebar", () => {
  it("hides Terminal, Computer and Browser while their features are off", async () => {
    serve({});
    renderSidebar();
    await loaded();
    expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Terminal" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Computer" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Browser" })).toBeNull();
  });

  it("shows each one once its feature is on", async () => {
    serve({ sandbox: true, browser: true, computer: true });
    renderSidebar();
    expect(await screen.findByRole("link", { name: "Browser" })).toHaveAttribute(
      "href",
      "/browser",
    );
    expect(screen.getByRole("link", { name: "Terminal" })).toHaveAttribute("href", "/terminal");
    expect(screen.getByRole("link", { name: "Computer" })).toHaveAttribute("href", "/computer");
  });

  it("shows Browser alone when only Browser is on", async () => {
    serve({ browser: true });
    renderSidebar();
    expect(await screen.findByRole("link", { name: "Browser" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Terminal" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Computer" })).toBeNull();
  });
});
