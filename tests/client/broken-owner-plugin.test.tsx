import React from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vite-plus/test";
import type { RouteObject } from "react-router-dom";
import type { Gift } from "@tiny-agents/plugin/web";
import type { OwnerPlugins } from "../../apps/web/src/shared/api/owner-plugins";
import { fakeApi } from "./fakes/api";
import { signedInAs } from "./fakes/viewer";

const HASH = "a".repeat(64);

type Door = {
  Nav: { give(value: unknown): Gift };
  Pages: { give(value: unknown): Gift };
  SettingsSections: { give(value: unknown): Gift };
};

const Fine = () => <p>Reading list page</p>;
const Icon = () => <svg data-testid="own-icon" />;
const Broken = (): React.ReactNode => {
  throw new Error("boom");
};
const Missing = (undefined as unknown as { Card: React.ComponentType } | undefined)?.Card;
const UsesMissingImport = () => React.createElement(Missing as unknown as string);

const running: OwnerPlugins = {
  folder: "/data/plugins",
  plugins: [
    {
      id: "reading",
      status: "running",
      hash: HASH,
      runningHash: HASH,
      error: null,
      server: false,
      page: true,
      builtIn: false,
      files: [{ path: "web.tsx", text: "" }],
      tools: [],
      approved: null,
      undoable: false,
    },
  ],
};

let logged: MockInstance<typeof console.error>;
let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  vi.resetModules();
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  api = fakeApi();
  signedInAs(api, "owner");
  api.get("/owner-plugins", () => running);
  api.get("/t3code", () => ({ ready: false, problem: "not_set_up", detail: null }));
  return () => logged.mockRestore();
});

async function openApp(
  path: string,
  give: (door: Door) => unknown,
  change: (routes: RouteObject[]) => void = () => {},
) {
  const { loadOwnerWebPlugins } = await import("@/lib/owner-web-plugins");
  const { setOwnerWebPlugins } = await import("@/plugins");
  const plugins = await loadOwnerWebPlugins(
    async () => [{ id: "reading", hash: HASH }],
    async () => {
      const offered = (
        globalThis as unknown as {
          __tinyAgents: (keys: string[]) => Promise<Record<string, Door>>;
        }
      ).__tinyAgents;
      const doors = await offered(["@tiny-agents/app"]);
      return { default: { id: "reading", give: give(doors["@tiny-agents/app"]!) } };
    },
  );
  setOwnerWebPlugins(plugins);
  const { appRoutes } = await import("@/App");
  const { useAuthStore } = await import("@groot/shell/store/auth");
  const { createMemoryRouter, RouterProvider } = await import("react-router-dom");
  const { AppQueryProvider } = await import("./query-provider");
  useAuthStore.setState({
    user: { id: 1, email: "owner@example.com", name: "Owner" } as never,
    isAuthenticated: true,
  } as never);
  change(appRoutes);
  const router = createMemoryRouter(appRoutes, { initialEntries: [path] });
  render(
    <AppQueryProvider>
      <RouterProvider router={router} />
    </AppQueryProvider>,
  );
  return router;
}

const link = (extra: Record<string, unknown> = {}) => ({
  group: "library",
  label: "Reading",
  to: "/reading",
  icon: Icon,
  ...extra,
});
const section = (extra: Record<string, unknown> = {}) => ({
  id: "reading",
  label: "Reading",
  group: "System",
  description: "What to read next.",
  icon: Icon,
  card: Fine,
  ...extra,
});

async function canSwitchItOff() {
  expect(
    await screen.findByRole("button", { name: "Switch off" }, { timeout: 5_000 }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
}

const settingsNav = async () =>
  within(await screen.findByRole("navigation", { name: "Settings sections" }));

const consoleText = () =>
  logged.mock.calls.map((call) => call.map((part) => String(part)).join(" ")).join("\n");

describe("an owner plugin whose page half is broken", () => {
  it.each([
    ["no icon", undefined],
    ["an element for an icon", <Icon key="icon" />],
    ["a word for an icon", "book"],
  ])("keeps its links, with a default icon, when it gives %s", async (_name, icon) => {
    await openApp("/settings/plugins", ({ Nav, SettingsSections }) => [
      Nav.give(link({ icon })),
      SettingsSections.give(section({ icon })),
    ]);
    await canSwitchItOff();
    const links = (await settingsNav()).getAllByRole("link", { name: "Reading" });
    expect(links.map((item) => item.querySelectorAll("svg").length)).toEqual([1, 1]);
  });

  it("keeps the main sidebar when a primary link has no icon", async () => {
    await openApp("/reading", ({ Nav, Pages }) => [
      Nav.give(link({ group: "primary", icon: undefined })),
      Pages.give({ paths: ["/reading"], page: Fine }),
    ]);
    expect(await screen.findByText("Reading list page")).toBeInTheDocument();
    const primary = within(screen.getByRole("navigation", { name: "Primary" }));
    expect(primary.getByRole("link", { name: "Reading" }).querySelector("svg")).not.toBeNull();
  });

  it.each<[string, (door: Door) => unknown, string]>([
    [
      "an undefined page",
      ({ Nav, Pages }) => [Nav.give(link()), Pages.give({ paths: ["/reading"], page: undefined })],
      "page must be a component",
    ],
    [
      "an element for a page",
      ({ Pages }) => [Pages.give({ paths: ["/reading"], page: <Fine /> })],
      "page must be a component",
    ],
    [
      "one path that is not a list",
      ({ Nav, Pages }) => [Nav.give(link()), Pages.give({ paths: "/reading", page: Fine })],
      "paths must be a list",
    ],
    [
      "a page over Settings",
      ({ Nav, Pages }) => [
        Nav.give(link()),
        Pages.give({ paths: ["/Settings/plugins"], page: Fine }),
      ],
      'the path "/Settings/plugins"',
    ],
    [
      "a page over every address",
      ({ Nav, Pages }) => [Nav.give(link()), Pages.give({ paths: ["/:a/plugins"], page: Fine })],
      'the path "/:a/plugins"',
    ],
    [
      "an undefined card",
      ({ Nav, SettingsSections }) => [
        Nav.give(link()),
        SettingsSections.give(section({ card: undefined })),
      ],
      "card must be a component",
    ],
    ["a link with no label", ({ Nav }) => [Nav.give(link({ label: undefined }))], "label"],
    ["a link with no address", ({ Nav }) => [Nav.give(link({ to: undefined }))], '"to"'],
    ["a gift that is undefined", ({ Nav }) => [Nav.give(link()), undefined], "give"],
    ["one gift outside a list", ({ Nav }) => Nav.give(link()), "give must be a list"],
  ])("refuses a plugin that gives %s, and says why", async (_name, give, why) => {
    await openApp("/settings/plugins", give);
    await canSwitchItOff();
    expect((await settingsNav()).queryByRole("link", { name: "Reading" })).toBeNull();
    expect(consoleText()).toContain('The page half of the plugin "reading" did not load.');
    expect(consoleText()).toContain(why);
  });

  it.each([
    ["throws", Broken],
    ["uses something its import does not have", UsesMissingImport],
  ])("shows a message in place of a page that %s, until the owner leaves it", async (_n, page) => {
    const router = await openApp("/reading", ({ Pages }) => [
      Pages.give({ paths: ["/reading"], page }),
    ]);
    expect(await screen.findByText('The plugin "reading" stopped working')).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Switch off plugin" })).toBeInTheDocument();
    await act(() => router.navigate("/settings/plugins"));
    await canSwitchItOff();
  });

  it("shows the page again on another of its addresses", async () => {
    const Sometimes = () => {
      if (window.name === "break") throw new Error("boom");
      return <p>Reading list page</p>;
    };
    window.name = "break";
    const router = await openApp("/reading", ({ Pages }) => [
      Pages.give({ paths: ["/reading", "/reading/:id"], page: Sometimes }),
    ]);
    await screen.findByText('The plugin "reading" stopped working');
    window.name = "";
    await act(() => router.navigate("/reading/1"));
    expect(await screen.findByText("Reading list page")).toBeInTheDocument();
  });

  it("shows a message in place of a settings card that throws", async () => {
    await openApp("/settings/reading", ({ SettingsSections }) => [
      SettingsSections.give(section({ card: Broken })),
    ]);
    expect(await screen.findByText('The plugin "reading" stopped working')).toBeInTheDocument();
    await userEvent.click((await settingsNav()).getByRole("link", { name: "Plugins" }));
    await canSwitchItOff();
  });

  it("shows the default icon in place of an icon that throws", async () => {
    await openApp("/settings/plugins", ({ Nav }) => [Nav.give(link({ icon: Broken }))]);
    await canSwitchItOff();
    const reading = (await settingsNav()).getByRole("link", { name: "Reading" });
    expect(reading.querySelector("svg")).not.toBeNull();
  });

  it("cannot take the place of the Plugins section", async () => {
    await openApp("/settings/plugins", ({ SettingsSections }) => [
      SettingsSections.give(section({ id: "plugins", before: "account" })),
    ]);
    await canSwitchItOff();
    expect((await settingsNav()).getAllByRole("link", { name: "Plugins" })).toHaveLength(1);
  });
});

describe("a page half that is fine", () => {
  it.each([
    ["memo", React.memo(Fine)],
    ["forwardRef", React.forwardRef(Fine)],
    ["lazy", React.lazy(async () => ({ default: Fine }))],
  ])("may give a %s component", async (_name, page) => {
    await openApp("/reading", ({ Pages, Nav }) => [
      Pages.give({ paths: ["/reading"], page }),
      Nav.give(link({ group: "primary", icon: React.memo(Icon) })),
    ]);
    expect(await screen.findByText("Reading list page")).toBeInTheDocument();
    expect(screen.getByTestId("own-icon")).toBeInTheDocument();
  });
});

describe("a page of the app's own that crashes", () => {
  const crash = (routes: RouteObject[], path: string): void => {
    for (const route of routes) {
      if (route.path === path) route.element = <Broken />;
      crash(route.children ?? [], path);
    }
  };

  it("keeps the sidebar and never shows the router's developer screen", async () => {
    await openApp(
      "/storage",
      () => [],
      (routes) => crash(routes, "/storage"),
    );
    expect(await screen.findByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
  });

  it("shows a plain message when it crashes outside the shell", async () => {
    await openApp(
      "/login",
      () => [],
      (routes) => crash(routes, "/login"),
    );
    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected Application Error/)).toBeNull();
  });
});
