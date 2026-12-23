/**
 * @vitest-environment jsdom
 *
 * Settings → T3 Code: where coding work is handed. The section shows the
 * connection's state and token expiry, its three settings, and the Sign in
 * and Check connection actions.
 */
import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import type { OptionView } from "../../../apps/web/src/shared/api/options";
import type { T3CodeStatus } from "../../../apps/web/src/plugins/t3code/contract";
import { fakeApi } from "../fakes/api";
import { signedInAs } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const status = (overrides: Partial<T3CodeStatus> = {}): T3CodeStatus => ({
  ready: true,
  problem: null,
  detail: null,
  signedIn: true,
  tokenExpiresAt: null,
  renews: false,
  checkedAt: "2026-12-01T00:00:00.000Z",
  baseUrl: "https://t3.test",
  ...overrides,
});

const option = (key: string, label: string, overrides: Partial<OptionView> = {}): OptionView => ({
  key,
  secret: false,
  value: null,
  set: false,
  env: null,
  field: null,
  core: { feature: "t3code", label, hint: "", placeholder: null },
  ...overrides,
});

const OPTIONS: OptionView[] = [
  option("t3codeUrl", "Server URL", { value: "https://t3.test", set: true }),
  option("t3codeToken", "Access token", { secret: true }),
  option("t3codeOrchestratorThread", "Orchestrator thread"),
  option("timeZone", "Time zone", {
    core: { feature: "clock", label: "Time zone", hint: "", placeholder: null },
  }),
];

function mount() {
  signedInAs(api, "owner");
  api.get("/options", () => ({ options: OPTIONS }));
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <MemoryRouter initialEntries={["/settings/t3code"]}>
          <Routes>
            <Route path="/settings/*" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

beforeEach(() => {
  api = fakeApi();
});

describe("Settings, T3 Code", () => {
  it("shows the connection, the token's expiry and the three settings", async () => {
    api.get("/t3code", () => status({ tokenExpiresAt: "2026-12-20T10:00:00.000Z", renews: true }));
    mount();

    expect(await screen.findByRole("heading", { level: 1, name: "T3 Code" })).toBeTruthy();
    expect((await screen.findByRole("status")).textContent).toBe("Connected");
    expect(
      screen.getByText(/^The access token lasts until .* and renews automatically\.$/),
    ).toBeTruthy();
    expect(await screen.findByLabelText("Server URL")).toHaveProperty("value", "https://t3.test");
    expect(screen.getByLabelText("Access token")).toHaveProperty("type", "password");
    expect(screen.getByLabelText("Orchestrator thread")).toBeTruthy();
    expect(screen.queryByLabelText("Time zone")).toBeNull();
  });

  it("says what is wrong, and when to sign in again for a token that does not renew", async () => {
    api.get("/t3code", () =>
      status({
        ready: false,
        problem: "no_orchestrator",
        detail: "Set the orchestrator thread T3 Code should hand work to.",
        tokenExpiresAt: "2026-12-20T10:00:00.000Z",
      }),
    );
    mount();

    expect((await screen.findByRole("status")).textContent).toBe(
      "Set the orchestrator thread T3 Code should hand work to.",
    );
    expect(screen.getByText(/; sign in again before then\.$/)).toBeTruthy();
  });

  it("checks the connection and shows what the check found", async () => {
    api.get("/t3code", () => status({ ready: false, problem: "not_set_up", signedIn: false }));
    api.post("/t3code/check", () =>
      status({ ready: false, problem: "unreachable", detail: "t3.test did not answer." }),
    );
    mount();

    await userEvent.click(await screen.findByRole("button", { name: "Check connection" }));

    await waitFor(() => expect(api.sent("POST", "/t3code/check")).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("t3.test did not answer."),
    );
  });

  it("opens T3 Code's sign-in page, then reloads the connection once it signs in", async () => {
    const popup = { location: { href: "about:blank" }, close: vi.fn() };
    vi.stubGlobal(
      "open",
      vi.fn(() => popup),
    );
    api.get("/t3code", () => status({ ready: false, problem: "sign_in", signedIn: false }));
    api.post("/t3code/sign-in", () => ({
      authorizationUrl: "https://t3.test/oauth/authorize?s=1",
    }));
    mount();

    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(popup.location.href).toBe("https://t3.test/oauth/authorize?s=1"));

    api.get("/t3code", () => status());
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        data: { type: "tiny-agents:oauth", id: "t3code" },
      }),
    );

    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Connected"));
    expect(await screen.findByRole("button", { name: "Sign in again" })).toBeTruthy();
  });
});
