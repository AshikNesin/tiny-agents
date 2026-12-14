/**
 * @vitest-environment jsdom
 *
 * Settings → Features: switches for the opt-in features, and the keys and
 * limits each one uses. A saved key is never shown back, and a value the
 * server environment sets is read-only.
 */
import React from "react";
import { render as renderBare, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { FeatureSettings } from "@/components/FeatureSettings";
import { fakeApi } from "../fakes/api";
import {
  type CoreField,
  type Features,
  type FeatureSwitchView,
  type OptionsData,
  type OptionView,
  type PlaceField,
  type BrowserPlaceView,
  type PlaceSocket,
  type SandboxPlaceView,
} from "../../../apps/web/src/shared/api/options";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

let api: ReturnType<typeof fakeApi>;

const field = (place: string, label: string, socket: PlaceSocket = "sandbox"): PlaceField => ({
  socket,
  place,
  label,
  hint: `${label}, for ${place}.`,
  placeholder: null,
});

const PLACE_OPTIONS: Record<string, PlaceField> = {
  sandboxHost: field("ssh", "Sandbox host"),
  sandboxUser: field("ssh", "Sandbox user"),
  cloudboxKey: field("cloudbox", "Cloud box key"),
  browserCdpUrl: field("cdp", "CDP URL", "browser"),
};

const core = (feature: CoreField["feature"], label: string): CoreField => ({
  feature,
  label,
  hint: `${label}, from the server.`,
  placeholder: null,
});

const CORE_OPTIONS: Record<string, CoreField> = {
  pushoverApiToken: core("notifications", "Pushover application token"),
  tinyfishApiKey: core("webSearch", "TinyFish API key"),
  browserLocale: core("browser", "Browser language"),
  sandboxEgressAllowlist: core("sandbox", "Sandbox outbound allowlist"),
  computerDesktopSize: core("computer", "Desktop size"),
  timeZone: core("clock", "Time zone"),
};

const BROWSER_PLACES: BrowserPlaceView[] = [
  { id: "local", label: "This server", note: null },
  { id: "cdp", label: "A CDP URL", note: "Any browser that speaks the DevTools Protocol." },
  { id: "sandbox", label: "The sandbox", note: null },
];

const PLACES: SandboxPlaceView[] = [
  { id: "ssh", label: "Your VM", note: null, inSettings: true },
  {
    id: "microvm",
    label: "AWS Lambda MicroVM",
    note: "The sandbox runs on an AWS Lambda MicroVM, set in the server environment as SANDBOX_PROVIDER.",
    inSettings: false,
  },
  {
    id: "cloudbox",
    label: "Cloud box",
    note: "Cloud box runs the machine and can see what runs on it.",
    inSettings: true,
  },
];

function data(overrides: Partial<Record<string, Partial<OptionView>>> = {}): OptionsData {
  const keys = [
    ...Object.keys(CORE_OPTIONS),
    "sandboxProvider",
    "browserProvider",
    ...Object.keys(PLACE_OPTIONS),
  ];
  return {
    options: keys.map((key) => ({
      key,
      secret: key.endsWith("Key") || key.endsWith("Token"),
      value: null,
      set: false,
      env: null,
      field: PLACE_OPTIONS[key] ?? null,
      core: CORE_OPTIONS[key] ?? null,
      ...overrides[key],
    })),
  };
}

const SWITCHES: FeatureSwitchView[] = [
  { name: "sandbox", title: "Sandbox", description: "Commands on a machine.", needs: null },
  { name: "browser", title: "Browser", description: "Web pages.", needs: null },
  { name: "computer", title: "Computer", description: "A desktop.", needs: "sandbox" },
  { name: "webSearch", title: "Web search", description: "Search the web.", needs: null },
  { name: "voice", title: "Voice input", description: "A mic button.", needs: null },
];

const featuresData = (features: Features, sandboxPlaces = PLACES, switches = SWITCHES) => ({
  features,
  switches,
  plugins: [],
  sandboxPlaces,
  browserPlaces: BROWSER_PLACES,
});

const ALL_ON: Features = {
  sandbox: true,
  browser: true,
  computer: true,
  webSearch: true,
  voice: true,
};

beforeEach(() => {
  api = fakeApi();
  api.get("/features", () => featuresData(ALL_ON));
  api.get("/features/sandbox/key", () => ({ publicKey: "ssh-ed25519 AAAAC3Nza tiny-agents" }));
});

describe("FeatureSettings", () => {
  it("turns a feature on and then shows its settings", async () => {
    let features: Features = { ...ALL_ON, browser: false };
    api.get("/features", () => featuresData(features));
    api.get("/options", () => data());
    const sent: unknown[] = [];
    api.put("/features/:name", (request) => {
      sent.push([request.params.name, request.body]);
      features = { ...features, browser: true };
      return featuresData(features);
    });
    render(<FeatureSettings />);

    await screen.findByLabelText("Sandbox host");
    expect(screen.queryByLabelText("Browser language")).toBeNull();
    await userEvent.click(screen.getByRole("switch", { name: "Browser" }));

    expect(sent).toEqual([["browser", { on: true }]]);
    expect(await screen.findByLabelText("Browser language")).toBeTruthy();
  });

  it("keeps Computer off until the sandbox is on", async () => {
    api.get("/features", () => featuresData({ ...ALL_ON, sandbox: false, computer: false }));
    api.get("/options", () => data());
    render(<FeatureSettings />);

    const computer = await screen.findByRole("switch", { name: "Computer" });
    expect(computer.hasAttribute("data-disabled")).toBe(true);
    expect(screen.getByText(/Turn on Sandbox first/)).toBeTruthy();
  });

  it("draws each card's title, description and dependency from the switches the server sends", async () => {
    const switches: FeatureSwitchView[] = [
      { name: "sandbox", title: "Sandbox", description: "Commands on a machine.", needs: null },
      { name: "computer", title: "Computer", description: "A desktop.", needs: null },
      {
        name: "webSearch",
        title: "Web lookups",
        description: "Searches run on the sandbox.",
        needs: "sandbox",
      },
    ];
    api.get("/features", () =>
      featuresData({ ...ALL_ON, sandbox: false, computer: false }, PLACES, switches),
    );
    api.get("/options", () => data());
    render(<FeatureSettings />);

    const lookups = await screen.findByRole("switch", { name: "Web lookups" });
    expect(lookups.hasAttribute("data-disabled")).toBe(false);
    expect(screen.getByText("Turn on Sandbox first. Searches run on the sandbox.")).toBeTruthy();
    const computer = screen.getByRole("switch", { name: "Computer" });
    expect(computer.hasAttribute("data-disabled")).toBe(false);
    expect(screen.getByText("A desktop.")).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Browser" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Voice input" })).toBeNull();
  });

  it("saves a key and then shows it only as saved", async () => {
    let state = data();
    api.get("/options", () => state);
    const saved: unknown[] = [];
    api.put("/options/:key", (request) => {
      saved.push([request.params.key, request.body]);
      state = data({ tinyfishApiKey: { set: true } });
      return state;
    });
    render(<FeatureSettings />);

    await userEvent.type(await screen.findByLabelText("TinyFish API key"), "tf-123");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toEqual([["tinyfishApiKey", { value: "tf-123" }]]);
    const field = await screen.findByPlaceholderText("Saved. Type to replace it.");
    expect((field as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
  });

  it("shows a value the server environment sets as read-only", async () => {
    api.get("/options", () =>
      data({
        browserLocale: { value: "de-DE", set: true, env: "BROWSER_LOCALE" },
      }),
    );
    render(<FeatureSettings />);

    const field = (await screen.findByLabelText("Browser language")) as HTMLInputElement;
    expect(field.value).toBe("de-DE");
    expect(field.disabled).toBe(true);
    expect(screen.getByText("Set in the server environment as BROWSER_LOCALE.")).toBeTruthy();
  });

  it("draws a core setting with the label and hint the server sends, under the feature it names", async () => {
    api.get("/options", () =>
      data({
        browserLocale: {
          core: {
            feature: "computer",
            label: "Chrome language",
            hint: "Sent to sites as Accept-Language.",
            placeholder: "de-DE",
          },
        },
      }),
    );
    render(<FeatureSettings />);

    const field = await screen.findByLabelText("Chrome language");
    expect(field.getAttribute("placeholder")).toBe("de-DE");
    expect(screen.getByText("Sent to sites as Accept-Language.")).toBeTruthy();
    expect(screen.queryByLabelText("Browser language")).toBeNull();
    const computer = screen.getByRole("region", { name: "Computer" });
    expect(within(computer).getByRole("switch", { name: "Computer" })).toBeChecked();
    expect(computer.contains(field)).toBe(true);
    expect(screen.getByRole("region", { name: "Browser" }).contains(field)).toBe(false);
  });

  it("shows the sandbox's SSH public key to put on the VM", async () => {
    api.get("/options", () => data());
    render(<FeatureSettings />);

    expect(await screen.findByText("ssh-ed25519 AAAAC3Nza tiny-agents")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy SSH key" })).toBeTruthy();
    expect(screen.getByText(/authorized_keys/)).toBeTruthy();
  });

  it("marks Your VM as where the sandbox runs before a place was ever saved", async () => {
    api.get("/options", () => data());
    render(<FeatureSettings />);

    expect(await screen.findByRole("radio", { name: "Your VM" })).toBeChecked();
    expect(screen.queryByText(/No plugin here offers/)).toBeNull();
  });

  it("moves the sandbox to a plugin's place and asks for its key instead of a host", async () => {
    let state = data();
    api.get("/options", () => state);
    api.get("/features/sandbox/key", () => ({
      publicKey:
        state.options.find((o) => o.key === "sandboxProvider")?.value === "cloudbox"
          ? null
          : "ssh-ed25519 AAAAC3Nza tiny-agents",
    }));
    const saved: unknown[] = [];
    api.put("/options/:key", (request) => {
      const { key } = request.params as { key: string };
      const { value } = request.body as { value: string };
      saved.push([key, value]);
      state = data({
        sandboxProvider: { value: "cloudbox", set: true },
        ...(key === "cloudboxKey" ? { cloudboxKey: { set: true } } : {}),
      });
      return state;
    });
    render(<FeatureSettings />);

    await screen.findByLabelText("Sandbox host");
    await userEvent.click(screen.getByRole("radio", { name: "Cloud box" }));

    expect(await screen.findByLabelText("Cloud box key")).toBeTruthy();
    expect(screen.queryByLabelText("Sandbox host")).toBeNull();
    expect(
      screen.getByText("Cloud box runs the machine and can see what runs on it."),
    ).toBeTruthy();
    expect(screen.queryByText("ssh-ed25519 AAAAC3Nza tiny-agents")).toBeNull();
    await userEvent.type(screen.getByLabelText("Cloud box key"), "cb_123");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(saved).toEqual([
      ["sandboxProvider", "cloudbox"],
      ["cloudboxKey", "cb_123"],
    ]);
    expect(await screen.findByPlaceholderText("Saved. Type to replace it.")).toBeTruthy();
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
    render(<FeatureSettings />);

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

  it("offers every sandbox place marked for Settings, and none that is set in the environment", async () => {
    api.get("/features", () =>
      featuresData(ALL_ON, [
        ...PLACES,
        { id: "boxes", label: "Boxes Inc.", note: null, inSettings: true },
      ]),
    );
    api.get("/options", () => data());
    render(<FeatureSettings />);

    expect(await screen.findByRole("radio", { name: "Boxes Inc." })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Your VM" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "AWS Lambda MicroVM" })).toBeNull();
  });

  it("says the server environment chose a MicroVM, and offers no choice", async () => {
    api.get("/options", () =>
      data({ sandboxProvider: { value: "microvm", set: true, env: "SANDBOX_PROVIDER" } }),
    );
    render(<FeatureSettings />);

    expect(await screen.findByText(/runs on an AWS Lambda MicroVM/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Cloud box" })).toBeNull();
    expect(screen.queryByLabelText("Sandbox host")).toBeNull();
  });
});
