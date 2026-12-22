import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import type {
  NotificationLogRow,
  NotificationSettingsResponse,
  NotificationStatus,
} from "@groot/shell/services/notifications";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import type { PushDeviceList } from "../../../apps/web/src/shared/api/push";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import type { PeopleMe } from "../../../apps/web/src/shared/api/people";

const status: NotificationStatus = {
  channel: "pushover",
  state: "not_configured",
  requiredEnv: [],
  devices: [],
};
const settings: NotificationSettingsResponse = {
  settings: {
    deliverTo: "off",
    events: {},
    quietHours: {
      enabled: false,
      start: "22:00",
      end: "07:00",
      timezone: "UTC",
      urgentBypass: true,
    },
    device: "",
    longRunMinutes: 5,
    coalesceSeconds: 30,
    reminderMinutes: 0,
    throttle: { perHour: 20, perBotPerMinute: 2 },
  },
  events: [],
};
const log: NotificationLogRow[] = [];
const devices: PushDeviceList = { devices: [] };

function Where() {
  const { pathname, hash } = useLocation();
  return <p data-testid="at">{pathname + hash}</p>;
}

function mountAt(path: string) {
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route path="/settings/*" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

describe("settings deep link", () => {
  it("keeps the linked section while the viewer's role loads", async () => {
    const api = fakeApi();
    api.get("/notifications/status", () => status);
    api.get("/notifications/settings", () => settings);
    api.get("/notifications/log", () => log);
    api.get("/notifications/devices", () => devices);
    let answer: (value: PeopleMe) => void = () => undefined;
    api.get("/people/me", () => new Promise<PeopleMe>((resolve) => (answer = resolve)));
    mountAt("/settings/notifications");
    await waitFor(() =>
      expect(api.requests.map((request) => request.path)).toEqual(["/people/me"]),
    );
    await act(async () => answer({ guest: false }));
    expect(await screen.findByText("Nothing sent yet.")).toBeTruthy();
    expect(screen.getByText("Recent notifications")).toBeTruthy();
    expect(screen.getByTestId("at").textContent).toBe("/settings/notifications");
  });

  it("sends an old My Chrome link to Browser and keeps its pairing code", async () => {
    const api = fakeApi();
    api.get("/people/me", () => ({ guest: false }));
    api.get("/features", () => new Promise<never>(() => {}));
    api.get("/options", () => new Promise<never>(() => {}));
    mountAt("/settings/own-chrome#pair=abc123");

    expect(await screen.findByRole("heading", { level: 1, name: "Browser" })).toBeTruthy();
    expect(screen.getByTestId("at").textContent).toBe("/settings/browser#pair=abc123");
  });

  it("opens the Sandbox section directly", async () => {
    const api = fakeApi();
    api.get("/people/me", () => ({ guest: false }));
    api.get("/features", () => new Promise<never>(() => {}));
    api.get("/options", () => new Promise<never>(() => {}));
    mountAt("/settings/sandbox");

    expect(await screen.findByRole("heading", { level: 1, name: "Sandbox" })).toBeTruthy();
    expect(screen.getByTestId("at").textContent).toBe("/settings/sandbox");
  });
});
