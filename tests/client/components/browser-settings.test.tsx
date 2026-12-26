/**
 * @vitest-environment jsdom
 *
 * Settings → Browser: the switch, the shared browser every bot uses by
 * default, the logins copied into it, and the browsers chosen bot by bot.
 * The My Chrome groups are a card the own-chrome plugin gives to the section.
 */
import React from "react";
import { render as renderBare, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { ConfirmProvider } from "@groot/ui/primitives";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import type {
  BrowserPlaceView,
  FeaturesData,
  OptionsData,
  OptionView,
} from "../../../apps/web/src/shared/api/options";
import { fakeApi } from "../fakes/api";
import { signedInAs } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

const MY_CHROME: BrowserPlaceView = { id: "own-chrome", label: "My Chrome", note: null };

const featuresData = (
  browser: boolean,
  botBrowserPlaces: BrowserPlaceView[] = [MY_CHROME],
): FeaturesData => ({
  features: {
    sandbox: true,
    browser,
    computer: true,
    webSearch: true,
    voice: true,
    voiceCalls: false,
  },
  switches: [
    { name: "sandbox", title: "Sandbox", description: "Commands on a machine.", needs: null },
    { name: "browser", title: "Browser", description: "Web pages.", needs: null },
  ],
  plugins: [],
  sandboxPlaces: [],
  browserPlaces: [
    { id: "local", label: "This server", note: null },
    { id: "cdp", label: "A CDP URL", note: "Any browser that speaks the DevTools Protocol." },
    { id: "boxes", label: "Boxes Inc.", note: null },
  ],
  botBrowserPlaces,
});

function data(overrides: Partial<Record<string, Partial<OptionView>>> = {}): OptionsData {
  const option = (key: string, about: Partial<OptionView>): OptionView => ({
    key,
    secret: false,
    value: null,
    set: false,
    env: null,
    field: null,
    core: null,
    ...about,
    ...overrides[key],
  });
  return {
    options: [
      option("browserProvider", {}),
      option("browserCdpUrl", {
        field: { socket: "browser", place: "cdp", label: "CDP URL", hint: "", placeholder: null },
      }),
      option("browserLocale", {
        core: { feature: "browser", label: "Browser language", hint: "", placeholder: null },
      }),
    ],
  };
}

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
  api.get("/features", () => featuresData(true));
  api.get("/options", () => data());
  api.get("/own-chrome", () => []);
  api.get("/own-chrome/logins", () => []);
});

const render = () =>
  renderBare(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/settings/browser"]}>
          <Routes>
            <Route path="/settings/*" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </GrootUIProvider>,
    { wrapper: AppQueryProvider },
  );

describe("BrowserSettings", () => {
  it("turns the browser on and then shows where the shared one runs", async () => {
    let on = false;
    api.get("/features", () => featuresData(on));
    const sent: unknown[] = [];
    api.put("/features/:name", (request) => {
      sent.push([request.params.name, request.body]);
      on = true;
      return featuresData(on);
    });
    render();

    const browser = await screen.findByRole("switch", { name: "Browser" });
    expect(screen.getByText(/bots can't browse anywhere/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Shared browser" })).toBeNull();
    await userEvent.click(browser);

    expect(sent).toEqual([["browser", { on: true }]]);
    const shared = await screen.findByRole("region", { name: "Shared browser" });
    expect(within(shared).getByLabelText("Browser language")).toBeInTheDocument();
    expect(screen.queryByText(/bots can't browse anywhere/)).toBeNull();
    expect(screen.queryByRole("switch", { name: "Sandbox" })).toBeNull();
  });

  it("offers every plugin's place for the shared browser, and My Chrome only per bot", async () => {
    render();

    const shared = await screen.findByRole("region", { name: "Shared browser" });
    expect(
      within(shared)
        .getAllByRole("radio")
        .map((place) => place.textContent),
    ).toEqual(["Automatic", "This server", "A CDP URL", "Boxes Inc."]);
    const mine = await screen.findByRole("region", { name: "My Chrome" });
    expect(screen.getAllByRole("region", { name: "My Chrome" })).toHaveLength(1);
    expect(screen.getByRole("region", { name: "Copied logins" })).toBeInTheDocument();
    expect(within(mine).getByText(/Only for the bots you choose/)).toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: "Connect a Chrome" })).toBeInTheDocument();
  });

  it("lists a place another plugin offers to single bots, and no Chrome setup without its plugin", async () => {
    api.get("/features", () =>
      featuresData(true, [{ id: "kiosk", label: "The kiosk", note: "A screen in the hall." }]),
    );
    render();

    const kiosk = await screen.findByRole("region", { name: "The kiosk" });
    expect(within(kiosk).getByText("A screen in the hall.")).toBeInTheDocument();
    expect(
      within(kiosk).getByText("In a bot's settings, set Where it browses to The kiosk."),
    ).toBeInTheDocument();
    await waitFor(() => expect(api.sent("GET", "/features")).not.toHaveLength(0));
    expect(screen.queryByRole("region", { name: "My Chrome" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Copied logins" })).toBeNull();
  });

  it("makes a pairing link that opens this section and carries the code", async () => {
    api.post("/own-chrome/pairing", () => ({ code: "abc123" }));
    render();

    await userEvent.click(await screen.findByRole("button", { name: "Connect a Chrome" }));

    expect(await screen.findByLabelText("Pairing link")).toHaveValue(
      `${window.location.origin}/settings/browser#pair=abc123`,
    );
  });

  it("lists the copied logins, and removes one the owner confirms", async () => {
    const user = userEvent.setup();
    let logins = [{ site: "github.com", copiedAt: "2026-12-11T10:00:00.000Z" }];
    api.get("/own-chrome/logins", () => logins);
    api.delete("/own-chrome/logins/:site", () => {
      logins = [];
      return { deleted: true };
    });
    render();
    await user.click(await screen.findByRole("button", { name: "Remove the copy of github.com" }));
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.getByText("No logins copied")).toBeInTheDocument());
  });

  it("moves the browser to a CDP URL, asks for the URL, and goes back to automatic", async () => {
    let state = data();
    api.get("/options", () => state);
    const saved: unknown[] = [];
    api.put("/options/:key", (request) => {
      const { key } = request.params as { key: string };
      const { value } = request.body as { value: string };
      saved.push([key, value]);
      state = data({
        ...(key === "browserProvider" && value ? { browserProvider: { value, set: true } } : {}),
        ...(key === "browserCdpUrl"
          ? { browserProvider: { value: "cdp", set: true }, browserCdpUrl: { value, set: true } }
          : {}),
      });
      return state;
    });
    render();

    expect(
      await screen.findByText(
        "A CDP URL if one is set, else the sandbox when it is on, else this server.",
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("CDP URL")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "A CDP URL" }));

    expect(await screen.findByLabelText("CDP URL")).toBeTruthy();
    expect(screen.getByText("Any browser that speaks the DevTools Protocol.")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("CDP URL"), "wss://browser.example/devtools/x");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(await screen.findByRole("radio", { name: "Automatic" }));

    expect(saved).toEqual([
      ["browserProvider", "cdp"],
      ["browserCdpUrl", "wss://browser.example/devtools/x"],
      ["browserProvider", ""],
    ]);
    await waitFor(() => expect(screen.queryByLabelText("CDP URL")).toBeNull());
  });
});
