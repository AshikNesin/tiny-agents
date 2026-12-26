/**
 * @vitest-environment jsdom
 *
 * Settings → Sandbox: the Sandbox switch, where the sandbox runs, its SSH key
 * and outbound allowlist, and the Computer switch and desktop options.
 */
import React from "react";
import { render as renderBare, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { SandboxSettings } from "@/pages/settings/SandboxSettings";
import { fakeApi } from "../fakes/api";
import {
  type CoreField,
  type Features,
  type FeatureSwitchView,
  type OptionsData,
  type OptionView,
  type PlaceField,
  type SandboxPlaceView,
} from "../../../apps/web/src/shared/api/options";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

let api: ReturnType<typeof fakeApi>;

const field = (place: string, label: string): PlaceField => ({
  socket: "sandbox",
  place,
  label,
  hint: `${label}, for ${place}.`,
  placeholder: null,
});

const PLACE_OPTIONS: Record<string, PlaceField> = {
  sandboxHost: field("ssh", "Sandbox host"),
  sandboxUser: field("ssh", "Sandbox user"),
  cloudboxKey: field("cloudbox", "Cloud box key"),
};

const core = (feature: CoreField["feature"], label: string): CoreField => ({
  feature,
  label,
  hint: `${label}, from the server.`,
  placeholder: null,
});

const CORE_OPTIONS: Record<string, CoreField> = {
  browserLocale: core("browser", "Browser language"),
  sandboxEgressAllowlist: core("sandbox", "Sandbox outbound allowlist"),
  computerDesktopSize: core("computer", "Desktop size"),
  computerExtraPackages: core("computer", "Extra desktop packages"),
  tinyfishApiKey: core("webSearch", "TinyFish API key"),
};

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
  const keys = [...Object.keys(CORE_OPTIONS), "sandboxProvider", ...Object.keys(PLACE_OPTIONS)];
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
  browserPlaces: [],
  botBrowserPlaces: [],
});

const ALL_ON: Features = {
  sandbox: true,
  browser: true,
  computer: true,
  webSearch: true,
  voice: true,
  voiceCalls: true,
};

beforeEach(() => {
  api = fakeApi();
  api.get("/features", () => featuresData(ALL_ON));
  api.get("/options", () => data());
  api.get("/features/sandbox/key", () => ({ publicKey: "ssh-ed25519 AAAAC3Nza tiny-agents" }));
});

describe("SandboxSettings", () => {
  it("turns Sandbox on and then shows its place picker, fields and outbound allowlist", async () => {
    let features: Features = { ...ALL_ON, sandbox: false, computer: false };
    api.get("/features", () => featuresData(features));
    const sent: unknown[] = [];
    api.put("/features/:name", (request) => {
      sent.push([request.params.name, request.body]);
      features = { ...features, sandbox: true };
      return featuresData(features);
    });
    render(<SandboxSettings />);

    const sandbox = await screen.findByRole("switch", { name: "Sandbox" });
    expect(screen.queryByLabelText("Sandbox host")).toBeNull();
    expect(screen.queryByLabelText("Sandbox outbound allowlist")).toBeNull();
    const computer = screen.getByRole("switch", { name: "Computer" });
    expect(computer.hasAttribute("data-disabled")).toBe(true);
    expect(screen.getByText(/Turn on Sandbox first/)).toBeTruthy();

    await userEvent.click(sandbox);

    expect(sent).toEqual([["sandbox", { on: true }]]);
    expect(await screen.findByLabelText("Sandbox host")).toBeTruthy();
    expect(screen.getByLabelText("Sandbox outbound allowlist")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Computer" }).hasAttribute("data-disabled")).toBe(
      false,
    );
    expect(screen.queryByRole("switch", { name: "Browser" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Web search" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Voice input" })).toBeNull();
  });

  it("turns Computer on and shows its desktop options", async () => {
    let features: Features = { ...ALL_ON, computer: false };
    api.get("/features", () => featuresData(features));
    const sent: unknown[] = [];
    api.put("/features/:name", (request) => {
      sent.push([request.params.name, request.body]);
      features = { ...features, computer: true };
      return featuresData(features);
    });
    render(<SandboxSettings />);

    await screen.findByLabelText("Sandbox host");
    expect(screen.queryByLabelText("Desktop size")).toBeNull();
    await userEvent.click(screen.getByRole("switch", { name: "Computer" }));

    expect(sent).toEqual([["computer", { on: true }]]);
    const computerRegion = await screen.findByRole("region", { name: "Computer" });
    expect(within(computerRegion).getByLabelText("Desktop size")).toBeTruthy();
    expect(within(computerRegion).getByLabelText("Extra desktop packages")).toBeTruthy();
  });

  it("shows a value the server environment sets as read-only", async () => {
    api.get("/options", () =>
      data({
        computerDesktopSize: { value: "1280x800", set: true, env: "COMPUTER_DESKTOP_SIZE" },
      }),
    );
    render(<SandboxSettings />);

    const field = (await screen.findByLabelText("Desktop size")) as HTMLInputElement;
    expect(field.value).toBe("1280x800");
    expect(field.disabled).toBe(true);
    expect(
      screen.getByText("Set in the server environment as COMPUTER_DESKTOP_SIZE."),
    ).toBeTruthy();
  });

  it("draws a core setting with the label and hint the server sends, under the feature it names", async () => {
    api.get("/options", () =>
      data({
        browserLocale: {
          core: {
            feature: "computer",
            label: "Desktop language",
            hint: "Sent to apps on the desktop.",
            placeholder: "de-DE",
          },
        },
      }),
    );
    render(<SandboxSettings />);

    const field = await screen.findByLabelText("Desktop language");
    expect(field.getAttribute("placeholder")).toBe("de-DE");
    expect(screen.getByText("Sent to apps on the desktop.")).toBeTruthy();
    expect(screen.queryByLabelText("Browser language")).toBeNull();
    const computer = screen.getByRole("region", { name: "Computer" });
    expect(within(computer).getByRole("switch", { name: "Computer" })).toBeChecked();
    expect(computer.contains(field)).toBe(true);
    expect(screen.getByRole("region", { name: "Sandbox" }).contains(field)).toBe(false);
  });

  it("shows the sandbox's SSH public key to put on the VM", async () => {
    render(<SandboxSettings />);

    expect(await screen.findByText("ssh-ed25519 AAAAC3Nza tiny-agents")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy SSH key" })).toBeTruthy();
    expect(screen.getByText(/authorized_keys/)).toBeTruthy();
  });

  it("marks Your VM as where the sandbox runs before a place was ever saved", async () => {
    render(<SandboxSettings />);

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
    render(<SandboxSettings />);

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

  it("offers every sandbox place marked for Settings, and none that is set in the environment", async () => {
    api.get("/features", () =>
      featuresData(ALL_ON, [
        ...PLACES,
        { id: "boxes", label: "Boxes Inc.", note: null, inSettings: true },
      ]),
    );
    render(<SandboxSettings />);

    expect(await screen.findByRole("radio", { name: "Boxes Inc." })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Your VM" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "AWS Lambda MicroVM" })).toBeNull();
  });

  it("says the server environment chose a MicroVM, and offers no choice", async () => {
    api.get("/options", () =>
      data({ sandboxProvider: { value: "microvm", set: true, env: "SANDBOX_PROVIDER" } }),
    );
    render(<SandboxSettings />);

    expect(await screen.findByText(/runs on an AWS Lambda MicroVM/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Cloud box" })).toBeNull();
    expect(screen.queryByLabelText("Sandbox host")).toBeNull();
  });
});
