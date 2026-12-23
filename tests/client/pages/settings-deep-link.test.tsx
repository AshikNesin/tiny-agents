import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import type {
  NotificationLogRow,
  NotificationSettingsResponse,
  NotificationStatus,
} from "@groot/shell/services/notifications";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import type { ObservabilityData } from "../../../apps/web/src/shared/api/observability";
import type { OptionView } from "../../../apps/web/src/shared/api/options";
import type { PushDeviceList } from "../../../apps/web/src/shared/api/push";
import type { T3CodeStatus } from "../../../apps/web/src/core-plugins/t3code/contract";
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
  const { pathname, search, hash } = useLocation();
  return <p data-testid="at">{pathname + search + hash}</p>;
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

  it("sends an old Observability link to Server, preserves search and hash, and renders log export", async () => {
    const api = fakeApi();
    const observability: ObservabilityData = {
      settings: {
        enabled: false,
        endpoint: "",
        protocol: "http/protobuf",
        serviceName: "",
        headers: [],
      },
      environment: null,
      active: "off",
    };
    api.get("/people/me", () => ({ guest: false }));
    api.get("/system/update", () => ({ supervised: false, status: null }));
    api.get("/observability", () => observability);
    mountAt("/settings/observability?tab=logs#collector");

    expect(await screen.findByRole("heading", { level: 1, name: "Server" })).toBeTruthy();
    expect(screen.getByTestId("at").textContent).toBe("/settings/server?tab=logs#collector");
    const logExport = await screen.findByRole("region", { name: "Log export" });
    expect(within(logExport).getByRole("switch", { name: "Export logs" })).toBeTruthy();
    expect(screen.getByLabelText("OTLP endpoint")).toBeTruthy();
  });

  it("sends an old T3 Code link to Use from other apps, preserves search and hash, and renders T3 Code", async () => {
    const api = fakeApi();
    const t3code: T3CodeStatus = {
      ready: true,
      problem: null,
      detail: null,
      signedIn: true,
      tokenExpiresAt: null,
      renews: false,
      checkedAt: "2026-12-01T00:00:00.000Z",
      baseUrl: "https://t3.test",
    };
    const options: OptionView[] = [
      {
        key: "t3codeUrl",
        secret: false,
        value: "https://t3.test",
        set: true,
        env: null,
        field: null,
        core: { feature: "t3code", label: "T3 Code server URL", hint: "", placeholder: null },
      },
    ];
    api.get("/people/me", () => ({ guest: false }));
    api.get("/assistants", () => []);
    api.get("/bots", () => []);
    api.get("/mcp/server", () => ({ url: "https://app.test/mcp" }));
    api.get("/mcp/keys", () => []);
    api.get("/mcp/connections", () => []);
    api.get("/t3code", () => t3code);
    api.get("/options", () => ({ options }));
    mountAt("/settings/t3code?from=task#sign-in");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Use from other apps" }),
    ).toBeTruthy();
    expect(screen.getByTestId("at").textContent).toBe("/settings/mcp?from=task#sign-in");
    const section = await screen.findByRole("region", { name: "T3 Code" });
    expect(await within(section).findByRole("status")).toHaveTextContent("Connected");
    expect(await within(section).findByLabelText("T3 Code server URL")).toHaveProperty(
      "value",
      "https://t3.test",
    );
  });
});
